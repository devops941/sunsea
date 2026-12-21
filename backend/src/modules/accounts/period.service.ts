import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

class PeriodService {
  async createPeriod(data: {
    periodName: string;
    startDate: string;
    endDate: string;
    companyId: string;
  }) {
    return (prisma as any).accountingPeriod.create({
      data: {
        periodName: data.periodName,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        companyId: data.companyId,
      },
    });
  }

  async listPeriods(companyId: string) {
    return (prisma as any).accountingPeriod.findMany({
      where: { companyId },
      orderBy: { startDate: "desc" },
    });
  }

  async closePeriod(id: number, closedBy?: string) {
    const period = await (prisma as any).accountingPeriod.findUnique({ where: { id } });
    if (!period) throw new ApiError(404, "Accounting period not found");
    if (period.isClosed) throw new ApiError(400, "Period is already closed");
    return (prisma as any).accountingPeriod.update({
      where: { id },
      data: { isClosed: true, closedAt: new Date(), closedBy: closedBy || null },
    });
  }

  async reopenPeriod(id: number) {
    const period = await (prisma as any).accountingPeriod.findUnique({ where: { id } });
    if (!period) throw new ApiError(404, "Accounting period not found");
    return (prisma as any).accountingPeriod.update({
      where: { id },
      data: { isClosed: false, closedAt: null, closedBy: null },
    });
  }

  /**
   * Check if a given date falls in a closed accounting period.
   * Normalizes timestamp to IST calendar date (`YYYY-MM-DDT00:00:00.000Z`)
   * so `@db.Date` boundaries (`startDate` / `endDate`) lock the full closing day too.
   * Throws ApiError(403) if locked.
   */
  async assertDateIsOpen(dateInput: Date | string, companyId?: string) {
    if (!dateInput) return;
    const raw = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(raw.getTime())) return;

    const istYmd = raw.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const dayDate = new Date(`${istYmd}T00:00:00.000Z`);

    const closedPeriod = await (prisma as any).accountingPeriod.findFirst({
      where: {
        isClosed: true,
        startDate: { lte: dayDate },
        endDate: { gte: dayDate },
        ...(companyId ? { companyId } : {}),
      },
    });
    if (closedPeriod) {
      throw new ApiError(
        403,
        `Date ${istYmd} falls in closed accounting period "${closedPeriod.periodName}". Contact Super Admin to reopen the period before making or editing entries.`
      );
    }
  }
}

export const periodService = new PeriodService();
