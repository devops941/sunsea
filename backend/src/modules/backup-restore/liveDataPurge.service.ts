import { AuditAction, Prisma, VoucherType } from "@prisma/client";
import { livePrisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { comparePassword } from "../../utils/hashPassword";
import { logAudit } from "../../utils/auditLog.util";
import { backupRestoreService } from "./backupRestore.service";

export type LivePurgeOption = "CUTOFF_DATE" | "CLEAR_ALL";

export interface PurgePreviewResult {
  option: LivePurgeOption;
  cutoffDate?: string;
  counts: {
    vouchers: number;
    salesInvoices: number;
    salesOrders: number;
    grnInvoices: number;
    purchaseOrders: number;
    salesReturns: number;
    purchaseReturns: number;
    expenses: number;
    pettyCashEntries: number;
    productionOrders: number;
    stockJournals: number;
    stockAdjustments: number;
    payrollRuns: number;
    salesRepEntries: number;
    telecallerLogs: number;
    auditLogs: number;
  };
  totalRecordsToDelete: number;
  carriedForwardLedgersCount: number;
  mastersPreservedNote: string;
}

export async function verifySuperAdminCredentials(userId: string, adminPassword: string) {
  if (!adminPassword) {
    throw new ApiError(400, "Super Admin password is required to delete live data.");
  }
  const isAdminTable = userId.startsWith("admin_");
  let ok = false;
  if (isAdminTable) {
    const admin = await livePrisma.admin.findUnique({
      where: { id: BigInt(userId.replace("admin_", "")) },
      select: { passwordHash: true },
    });
    if (admin) ok = await comparePassword(adminPassword, admin.passwordHash);
  } else {
    const user = await livePrisma.user.findUnique({
      where: { userId },
      select: { passwordHash: true },
    });
    if (user) ok = await comparePassword(adminPassword, user.passwordHash);
  }
  if (!ok) {
    throw new ApiError(400, "Super Admin password verification failed.");
  }
}

function parseCutoffEnd(cutoffDateStr?: string): Date {
  if (!cutoffDateStr) {
    throw new ApiError(400, "Cutoff date is required for Option A (Purge Before Cutoff Date).");
  }
  const d = new Date(`${cutoffDateStr.slice(0, 10)}T23:59:59.999Z`);
  if (Number.isNaN(d.getTime())) {
    throw new ApiError(400, "Invalid cutoff date.");
  }
  return d;
}

export async function previewLiveDataPurge(input: {
  option: LivePurgeOption;
  cutoffDate?: string;
}): Promise<PurgePreviewResult> {
  if (input.option === "CUTOFF_DATE") {
    const cutoffEnd = parseCutoffEnd(input.cutoffDate);
    const [
      vouchers,
      salesInvoices,
      salesOrders,
      grnInvoices,
      purchaseOrders,
      salesReturns,
      purchaseReturns,
      expenses,
      pettyCashEntries,
      productionOrders,
      stockJournals,
      stockAdjustments,
      payrollRuns,
      salesRepEntries,
      telecallerLogs,
      auditLogs,
      bsLedgers,
    ] = await Promise.all([
      livePrisma.voucher.count({ where: { date: { lte: cutoffEnd } } }),
      livePrisma.salesInvoice.count({ where: { invoiceDate: { lte: cutoffEnd } } }),
      livePrisma.salesOrder.count({
        where: {
          orderDate: { lte: cutoffEnd },
          salesInvoices: { none: {} },
        },
      }),
      livePrisma.grnInvoice.count({ where: { grnDate: { lte: cutoffEnd } } }),
      livePrisma.purchaseOrder.count({
        where: {
          poDate: { lte: cutoffEnd },
          grnInvoices: { none: {} },
        },
      }),
      livePrisma.salesReturn.count({ where: { returnDate: { lte: cutoffEnd } } }),
      livePrisma.purchaseReturn.count({ where: { returnDate: { lte: cutoffEnd } } }),
      livePrisma.expense.count({ where: { date: { lte: cutoffEnd } } }),
      livePrisma.pettyCashEntry.count({ where: { entryDate: { lte: cutoffEnd } } }),
      livePrisma.productionOrder.count({
        where: {
          orderDate: { lte: cutoffEnd },
          goodsDispatchItems: { none: { dispatch: { dispatchDate: { gt: cutoffEnd } } } },
          hourlyProductions: { none: { productionDate: { gt: cutoffEnd } } },
          dailyProductionPlans: { none: { productionDate: { gt: cutoffEnd } } },
          weeklyMachinePrograms: { none: { weekStartDate: { gt: cutoffEnd } } },
          productionWastages: { none: { createdAt: { gt: cutoffEnd } } },
          shiftRecords: { none: { recordedDate: { gt: cutoffEnd } } },
          rawMaterialTransactions: { none: { txnDateTime: { gt: cutoffEnd } } },
          finishedGoodsTransactions: { none: { txnDateTime: { gt: cutoffEnd } } },
          stockAdjustments: { none: { adjustmentDate: { gt: cutoffEnd } } },
        },
      }),
      livePrisma.stockJournal.count({ where: { journalDate: { lte: cutoffEnd } } }),
      livePrisma.stockAdjustment.count({ where: { adjustmentDate: { lte: cutoffEnd } } }),
      livePrisma.payrollRun.count({ where: { createdAt: { lte: cutoffEnd } } }),
      livePrisma.salesRepDailyEntry.count({
        where: {
          entryDate: { lte: cutoffEnd },
          NOT: {
            paymentMode: "CHEQUE",
            status: { notIn: ["CHEQUE_HANDED_OVER", "CHEQUE_APPROVED", "CHEQUE_REJECTED"] },
          },
        },
      }),
      livePrisma.telecallerCallLog.count({ where: { calledAt: { lte: cutoffEnd } } }),
      livePrisma.auditLog.count({ where: { changedAt: { lte: cutoffEnd } } }),
      livePrisma.accountLedger.count({
        where: {
          type: { in: ["ASSET", "LIABILITY", "EQUITY"] },
          code: { not: "EQ-001" },
        },
      }),
    ]);

    const counts = {
      vouchers,
      salesInvoices,
      salesOrders,
      grnInvoices,
      purchaseOrders,
      salesReturns,
      purchaseReturns,
      expenses,
      pettyCashEntries,
      productionOrders,
      stockJournals,
      stockAdjustments,
      payrollRuns,
      salesRepEntries,
      telecallerLogs,
      auditLogs,
    };

    return {
      option: "CUTOFF_DATE",
      cutoffDate: cutoffEnd.toISOString().slice(0, 10),
      counts,
      totalRecordsToDelete: Object.values(counts).reduce((a, b) => a + b, 0),
      carriedForwardLedgersCount: bsLedgers,
      mastersPreservedNote:
        "All Customers, Suppliers, Products, Raw Materials, Stores, Machines, Employees, Sales Reps, Telecallers, Users, Roles, Pending Salary Advances & Backup History remain untouched. Net Balance Sheet & Profit/Loss balances carry forward into Opening Balance vouchers.",
    };
  }

  // Option B: CLEAR_ALL
  const [
    vouchers,
    salesInvoices,
    salesOrders,
    grnInvoices,
    purchaseOrders,
    salesReturns,
    purchaseReturns,
    expenses,
    pettyCashEntries,
    productionOrders,
    stockJournals,
    stockAdjustments,
    payrollRuns,
    salesRepEntries,
    telecallerLogs,
    auditLogs,
  ] = await Promise.all([
    livePrisma.voucher.count(),
    livePrisma.salesInvoice.count(),
    livePrisma.salesOrder.count(),
    livePrisma.grnInvoice.count(),
    livePrisma.purchaseOrder.count(),
    livePrisma.salesReturn.count(),
    livePrisma.purchaseReturn.count(),
    livePrisma.expense.count(),
    livePrisma.pettyCashEntry.count(),
    livePrisma.productionOrder.count(),
    livePrisma.stockJournal.count(),
    livePrisma.stockAdjustment.count(),
    livePrisma.payrollRun.count(),
    livePrisma.salesRepDailyEntry.count(),
    livePrisma.telecallerCallLog.count(),
    livePrisma.auditLog.count(),
  ]);

  const counts = {
    vouchers,
    salesInvoices,
    salesOrders,
    grnInvoices,
    purchaseOrders,
    salesReturns,
    purchaseReturns,
    expenses,
    pettyCashEntries,
    productionOrders,
    stockJournals,
    stockAdjustments,
    payrollRuns,
    salesRepEntries,
    telecallerLogs,
    auditLogs,
  };

  return {
    option: "CLEAR_ALL",
    counts,
    totalRecordsToDelete: Object.values(counts).reduce((a, b) => a + b, 0),
    carriedForwardLedgersCount: 0,
    mastersPreservedNote:
      "All transactional history (invoices, orders, vouchers, production, payroll, stock logs) will be cleared. Customers, Suppliers, Products, Employees, Users, Roles, Company Settings & Backups remain intact.",
  };
}

export async function executeLiveDataPurge(input: {
  option: LivePurgeOption;
  cutoffDate?: string;
  resetStockBalances?: boolean;
  backupPassword?: string;
  confirmText: string;
  adminPassword: string;
  userId: string;
  userName?: string;
}) {
  if (input.confirmText?.trim() !== "DELETE LIVE DATA") {
    throw new ApiError(
      400,
      'Confirmation phrase mismatch. Type exact text: "DELETE LIVE DATA".'
    );
  }

  await verifySuperAdminCredentials(input.userId, input.adminPassword);

  const cutoffEnd =
    input.option === "CUTOFF_DATE" ? parseCutoffEnd(input.cutoffDate) : null;

  // Mandatory Pre-Clear Full .DAT Safety Backup BEFORE modifying LIVE database
  const safetyBackup = await backupRestoreService.createBackup({
    scope: "FULL",
    mode: "PRE_RESTORE_SAFETY",
    password: input.backupPassword,
    storageTarget: "LOCAL",
    notes:
      input.option === "CUTOFF_DATE"
        ? `Auto pre-purge backup before clearing live transactions <= ${input.cutoffDate}`
        : "Auto pre-purge backup before clearing all live transactions (Fresh Start)",
    userId: input.userId,
    userName: input.userName,
  });

  if (input.option === "CUTOFF_DATE" && cutoffEnd) {
    const result = await purgeBeforeCutoffDate(cutoffEnd);
    await logAudit(
      "LIVE_PURGE_CUTOFF",
      safetyBackup.id,
      AuditAction.DELETE,
      input.userId,
      `Purged <= ${input.cutoffDate} (Backup: ${safetyBackup.backupCode})`
    ).catch(() => {});

    return {
      option: "CUTOFF_DATE",
      safetyBackup: {
        id: safetyBackup.id,
        backupCode: safetyBackup.backupCode,
        fileName: safetyBackup.fileName,
        sizeBytes: safetyBackup.sizeBytes.toString(),
      },
      ...result,
    };
  }

  const result = await purgeAllLiveTransactions(Boolean(input.resetStockBalances));
  await logAudit(
    "LIVE_PURGE_ALL",
    safetyBackup.id,
    AuditAction.DELETE,
    input.userId,
    `Cleared all live transactions (Backup: ${safetyBackup.backupCode})`
  ).catch(() => {});

  return {
    option: "CLEAR_ALL",
    safetyBackup: {
      id: safetyBackup.id,
      backupCode: safetyBackup.backupCode,
      fileName: safetyBackup.fileName,
      sizeBytes: safetyBackup.sizeBytes.toString(),
    },
    ...result,
  };
}

/**
 * Option A: Carry forward closing balances for ASSET/LIABILITY/EQUITY ledgers
 * (and Party opening balances) up to `cutoffEnd`, then safely delete transactions <= `cutoffEnd`.
 */
export async function purgeBeforeCutoffDate(cutoffEnd: Date) {
  const nextOpeningDate = new Date(cutoffEnd.getTime() + 1000);
  const dateTag = cutoffEnd.toISOString().slice(0, 10).replace(/-/g, "");

  return livePrisma.$transaction(
    async (tx) => {
      // 1. Ensure EQ-001 (Opening Balance Equity) and RE-001 (Retained Earnings / P&L) exist
      let eqLedger = await tx.accountLedger.findUnique({ where: { code: "EQ-001" } });
      if (!eqLedger) {
        eqLedger = await tx.accountLedger.create({
          data: {
            code: "EQ-001",
            name: "Opening Balance Equity",
            type: "EQUITY",
            group: "Equity",
            isActive: true,
          },
        });
      }

      let reLedger = await tx.accountLedger.findUnique({ where: { code: "RE-001" } });
      if (!reLedger) {
        reLedger = await tx.accountLedger.create({
          data: {
            code: "RE-001",
            name: "Retained Earnings / Profit & Loss A/c",
            type: "EQUITY",
            group: "Reserves & Surplus",
            isActive: true,
          },
        });
      }

      // 2. Compute net balance (debit - credit) per ledger for all vouchers <= cutoffEnd
      const ledgerSums: { ledgerId: number; netBalance: string }[] =
        await tx.$queryRaw`
          SELECT "ledgerId", SUM("delta")::text AS "netBalance"
          FROM (
            SELECT ji."debitLedgerId" AS "ledgerId", ji."debitAmount" AS "delta"
            FROM "public"."journal_items" ji
            JOIN "public"."vouchers" v ON v.id = ji."voucherId"
            WHERE ji."debitLedgerId" IS NOT NULL AND v."date" <= ${cutoffEnd}
            UNION ALL
            SELECT ji."creditLedgerId" AS "ledgerId", -ji."creditAmount" AS "delta"
            FROM "public"."journal_items" ji
            JOIN "public"."vouchers" v ON v.id = ji."voucherId"
            WHERE ji."creditLedgerId" IS NOT NULL AND v."date" <= ${cutoffEnd}
          ) t
          GROUP BY "ledgerId"
        `;

      const balanceByLedgerId = new Map<number, number>(
        ledgerSums.map((r) => [r.ledgerId, Number(r.netBalance || 0)])
      );

      // Compute Net Profit / Loss across all INCOME and EXPENSE ledgers <= cutoffEnd
      // Credit > Debit (negative net) = Net Profit; Debit > Credit (positive net) = Net Loss
      const pnlLedgers = await tx.accountLedger.findMany({
        where: { type: { in: ["INCOME", "EXPENSE"] } },
        select: { id: true },
      });
      const netPnL = pnlLedgers.reduce(
        (sum, l) => sum + (balanceByLedgerId.get(l.id) || 0),
        0
      );
      if (Math.abs(netPnL) >= 0.01) {
        balanceByLedgerId.set(
          reLedger.id,
          (balanceByLedgerId.get(reLedger.id) || 0) + netPnL
        );
      }

      const bsLedgers = await tx.accountLedger.findMany({
        where: {
          type: { in: ["ASSET", "LIABILITY", "EQUITY"] },
          code: { not: "EQ-001" },
        },
        select: {
          id: true,
          code: true,
          name: true,
          customerId: true,
          supplierId: true,
        },
      });

      // 3. Find invoices/returns/orders/production eligible for cutoff deletion cleanly in FK order
      const delSalesInvoices = await tx.salesInvoice.findMany({
        where: { invoiceDate: { lte: cutoffEnd } },
        select: { id: true },
      });
      const delSalesInvoiceIds = delSalesInvoices.map((i) => i.id);

      const delGrnInvoices = await tx.grnInvoice.findMany({
        where: { grnDate: { lte: cutoffEnd } },
        select: { id: true },
      });
      const delGrnInvoiceIds = delGrnInvoices.map((g) => g.id);

      const deletedSalesReturns = await tx.salesReturn.deleteMany({
        where: {
          OR: [
            { returnDate: { lte: cutoffEnd } },
            ...(delSalesInvoiceIds.length > 0
              ? [{ salesInvoiceId: { in: delSalesInvoiceIds } }]
              : []),
          ],
        },
      });

      const deletedPurchaseReturns = await tx.purchaseReturn.deleteMany({
        where: {
          OR: [
            { returnDate: { lte: cutoffEnd } },
            ...(delGrnInvoiceIds.length > 0
              ? [{ grnInvoiceId: { in: delGrnInvoiceIds } }]
              : []),
          ],
        },
      });

      const deletedSalesInvoices = delSalesInvoiceIds.length
        ? await tx.salesInvoice.deleteMany({ where: { id: { in: delSalesInvoiceIds } } })
        : { count: 0 };

      const deletedGrnInvoices = delGrnInvoiceIds.length
        ? await tx.grnInvoice.deleteMany({ where: { id: { in: delGrnInvoiceIds } } })
        : { count: 0 };

      // Clear self-FK before deleting uninvoiced sales orders & purchase orders <= cutoffEnd
      await tx.salesOrder.updateMany({
        where: {
          orderDate: { lte: cutoffEnd },
          salesInvoices: { none: {} },
        },
        data: { sourceSalesOrderId: null },
      });
      const deletedSalesOrders = await tx.salesOrder.deleteMany({
        where: {
          orderDate: { lte: cutoffEnd },
          salesInvoices: { none: {} },
        },
      });

      const deletedPurchaseOrders = await tx.purchaseOrder.deleteMany({
        where: {
          poDate: { lte: cutoffEnd },
          grnInvoices: { none: {} },
        },
      });

      // Production & Stock children dated <= cutoffEnd
      await tx.goodsDispatch.deleteMany({ where: { dispatchDate: { lte: cutoffEnd } } });
      await tx.hourlyProduction.deleteMany({ where: { productionDate: { lte: cutoffEnd } } });
      await tx.dailyProductionPlan.deleteMany({ where: { productionDate: { lte: cutoffEnd } } });
      await tx.productionWastage.deleteMany({ where: { createdAt: { lte: cutoffEnd } } });
      await tx.productShiftRecord.deleteMany({ where: { recordedDate: { lte: cutoffEnd } } });
      await tx.weeklyMachineProgram.deleteMany({ where: { weekStartDate: { lte: cutoffEnd } } });
      await tx.finishedGoodsTransaction.deleteMany({ where: { txnDateTime: { lte: cutoffEnd } } });
      await tx.rawMaterialTransaction.deleteMany({ where: { txnDateTime: { lte: cutoffEnd } } });
      await tx.eodStockSnapshot.deleteMany({ where: { snapshotDate: { lte: cutoffEnd } } });
      await tx.machineOeeSnapshot.deleteMany({ where: { productionDate: { lte: cutoffEnd } } });
      const deletedStockJournals = await tx.stockJournal.deleteMany({ where: { journalDate: { lte: cutoffEnd } } });
      const deletedStockAdjustments = await tx.stockAdjustment.deleteMany({ where: { adjustmentDate: { lte: cutoffEnd } } });

      const deletedProductionOrders = await tx.productionOrder.deleteMany({
        where: {
          orderDate: { lte: cutoffEnd },
          goodsDispatchItems: { none: {} },
          hourlyProductions: { none: {} },
          dailyProductionPlans: { none: {} },
          weeklyMachinePrograms: { none: {} },
          productionWastages: { none: {} },
          shiftRecords: { none: {} },
          rawMaterialTransactions: { none: {} },
          finishedGoodsTransactions: { none: {} },
          stockAdjustments: { none: {} },
        },
      });

      // Expenses, Petty Cash, Payroll, Sales Reps, Telecaller logs, Audit
      const deletedExpenses = await tx.expense.deleteMany({
        where: { date: { lte: cutoffEnd } },
      });
      const deletedPettyCash = await tx.pettyCashEntry.deleteMany({
        where: { entryDate: { lte: cutoffEnd } },
      });
      await tx.payrollResult.deleteMany({
        where: { payrollRun: { createdAt: { lte: cutoffEnd } } },
      });
      const deletedPayrollRuns = await tx.payrollRun.deleteMany({
        where: { createdAt: { lte: cutoffEnd }, results: { none: {} } },
      });
      // Preserve unrecovered PENDING / PARTIAL employee salary advances for next FY payroll deductions
      await tx.salaryAdvance.deleteMany({
        where: {
          disbursedDate: { lte: cutoffEnd },
          status: { notIn: ["PENDING", "PARTIAL"] },
        },
      });
      await tx.attendanceRecord.deleteMany({
        where: { date: { lte: cutoffEnd.toISOString().slice(0, 10) } },
      });
      // Identify Sales Reps with un-transferred Cash/UPI In-Hand balances so their UPI breakdown stays accurate
      const salesReps = await tx.salesRep.findMany({
        select: { id: true, repCode: true },
      });
      const repLedgerByCode = new Map(
        bsLedgers
          .filter((l) => l.code.toUpperCase().startsWith("REP-"))
          .map((l) => [l.code.toUpperCase(), l.id])
      );
      const repsWithOpenInHandIds = salesReps
        .filter((rep) => {
          const lid = repLedgerByCode.get(`REP-${rep.repCode.toUpperCase()}`);
          return lid ? (balanceByLedgerId.get(lid) || 0) > 0.01 : false;
        })
        .map((rep) => rep.id);

      const deletedSalesRepEntries = await tx.salesRepDailyEntry.deleteMany({
        where: {
          entryDate: { lte: cutoffEnd },
          // Preserve pending / un-handed-over cheques for next FY
          NOT: {
            paymentMode: "CHEQUE",
            status: { notIn: ["CHEQUE_HANDED_OVER", "CHEQUE_APPROVED", "CHEQUE_REJECTED"] },
          },
          // Preserve UPI entries for reps who still have un-transferred In-Hand balance
          ...(repsWithOpenInHandIds.length > 0
            ? {
                AND: [
                  {
                    NOT: {
                      paymentMode: "UPI",
                      salesRepId: { in: repsWithOpenInHandIds },
                    },
                  },
                ],
              }
            : {}),
        },
      });
      await tx.telecallerFollowUp.deleteMany({
        where: {
          OR: [
            { scheduledAt: { lte: cutoffEnd } },
            { createdAt: { lte: cutoffEnd } },
          ],
        },
      });
      const deletedTelecallerLogs = await tx.telecallerCallLog.deleteMany({
        where: { calledAt: { lte: cutoffEnd } },
      });
      const deletedAuditLogs = await tx.auditLog.deleteMany({
        where: { changedAt: { lte: cutoffEnd } },
      });

      // 4. Delete all Vouchers <= cutoffEnd (cascades to journal_items)
      const deletedVouchers = await tx.voucher.deleteMany({
        where: { date: { lte: cutoffEnd } },
      });

      // 5. Recreate carry-forward Opening Balance Vouchers dated cutoffEnd + 1
      let carriedForwardCount = 0;
      for (const ledger of bsLedgers) {
        const net = Number((balanceByLedgerId.get(ledger.id) || 0).toFixed(2));

        // Update customer/supplier openingBalance cleanly so party sync matches
        if (ledger.customerId) {
          await tx.customer.update({
            where: { id: ledger.customerId },
            data: {
              openingBalance: new Prisma.Decimal(Math.abs(net).toFixed(2)),
              openingBalanceType: net < 0 ? "CREDIT" : "DEBIT",
              outstandingAmount: new Prisma.Decimal(Math.max(0, net).toFixed(2)),
            },
          });
        } else if (ledger.supplierId) {
          await tx.supplier.update({
            where: { id: ledger.supplierId },
            data: {
              openingBalance: new Prisma.Decimal(Math.abs(net).toFixed(2)),
              openingBalanceType: net <= 0 ? "CREDIT" : "DEBIT",
            },
          });
        }

        if (Math.abs(net) < 0.01) continue;

        const absVal = new Prisma.Decimal(Math.abs(net).toFixed(2));
        const isDebit = net > 0;
        const refDocType = ledger.customerId
          ? "CUSTOMER_OPENING_BALANCE"
          : ledger.supplierId
          ? "SUPPLIER_OPENING_BALANCE"
          : "LEDGER_OPENING_BALANCE";
        const refDocId = ledger.customerId
          ? String(ledger.customerId)
          : ledger.supplierId
          ? String(ledger.supplierId)
          : String(ledger.id);

        // If an opening balance voucher already existed AFTER cutoffEnd, replace it
        await tx.voucher.deleteMany({
          where: { refDocType, refDocId },
        });

        const rawVoucherNo = `JV-OP-${ledger.code}-${dateTag}`;
        const safeVoucherNo =
          rawVoucherNo.length <= 30
            ? rawVoucherNo
            : `JV-OP-${ledger.code.slice(0, Math.max(1, 30 - 16 - String(ledger.id).length))}-${ledger.id}-${dateTag}`.slice(0, 30);

        await tx.voucher.create({
          data: {
            voucherNo: safeVoucherNo,
            type: VoucherType.JOURNAL,
            date: nextOpeningDate,
            narration: `Closing balance carried forward as on ${cutoffEnd.toISOString().slice(0, 10)} (${ledger.name})`,
            refDocType,
            refDocId,
            items: {
              create: [
                {
                  debitLedgerId: isDebit ? ledger.id : eqLedger.id,
                  debitAmount: absVal,
                  creditAmount: new Prisma.Decimal(0),
                  narration: isDebit ? "Carried forward Debit balance" : "Contra Equity",
                },
                {
                  creditLedgerId: isDebit ? eqLedger.id : ledger.id,
                  debitAmount: new Prisma.Decimal(0),
                  creditAmount: absVal,
                  narration: isDebit ? "Contra Equity" : "Carried forward Credit balance",
                },
              ],
            },
          },
        });
        carriedForwardCount++;
      }

      return {
        deletedCounts: {
          vouchers: deletedVouchers.count,
          salesInvoices: deletedSalesInvoices.count,
          salesOrders: deletedSalesOrders.count,
          grnInvoices: deletedGrnInvoices.count,
          purchaseOrders: deletedPurchaseOrders.count,
          salesReturns: deletedSalesReturns.count,
          purchaseReturns: deletedPurchaseReturns.count,
          expenses: deletedExpenses.count,
          pettyCashEntries: deletedPettyCash.count,
          productionOrders: deletedProductionOrders.count,
          stockJournals: deletedStockJournals.count,
          stockAdjustments: deletedStockAdjustments.count,
          payrollRuns: deletedPayrollRuns.count,
          salesRepEntries: deletedSalesRepEntries.count,
          telecallerLogs: deletedTelecallerLogs.count,
          auditLogs: deletedAuditLogs.count,
        },
        carriedForwardLedgersCount: carriedForwardCount,
      };
    },
    { maxWait: 20000, timeout: 180000 }
  );
}

/**
 * Option B: Clear ALL live transactions (Fresh Start) while preserving all
 * Masters (Company, Users, Roles, Customers, Suppliers, Products, Employees, Ledgers).
 */
async function purgeAllLiveTransactions(resetStockBalances: boolean) {
  return livePrisma.$transaction(
    async (tx) => {
      const deletedSalesReturns = await tx.salesReturn.deleteMany({});
      const deletedPurchaseReturns = await tx.purchaseReturn.deleteMany({});
      const deletedSalesInvoices = await tx.salesInvoice.deleteMany({});
      const deletedGrnInvoices = await tx.grnInvoice.deleteMany({});

      await tx.salesOrder.updateMany({ data: { sourceSalesOrderId: null } });
      const deletedSalesOrders = await tx.salesOrder.deleteMany({});
      const deletedPurchaseOrders = await tx.purchaseOrder.deleteMany({});

      await tx.goodsDispatch.deleteMany({});
      await tx.hourlyProduction.deleteMany({});
      await tx.dailyProductionPlan.deleteMany({});
      await tx.productionWastage.deleteMany({});
      await tx.productShiftRecord.deleteMany({});
      await tx.weeklyMachineProgram.deleteMany({});
      await tx.finishedGoodsTransaction.deleteMany({});
      await tx.rawMaterialTransaction.deleteMany({});
      await tx.eodStockSnapshot.deleteMany({});
      await tx.machineOeeSnapshot.deleteMany({});
      const deletedStockJournals = await tx.stockJournal.deleteMany({});
      const deletedStockAdjustments = await tx.stockAdjustment.deleteMany({});
      const deletedProductionOrders = await tx.productionOrder.deleteMany({});

      const deletedExpenses = await tx.expense.deleteMany({});
      const deletedPettyCash = await tx.pettyCashEntry.deleteMany({});
      await tx.payrollResult.deleteMany({});
      const deletedPayrollRuns = await tx.payrollRun.deleteMany({});
      await tx.salaryAdvance.deleteMany({});
      await tx.attendanceRecord.deleteMany({});
      const deletedSalesRepEntries = await tx.salesRepDailyEntry.deleteMany({});
      await tx.telecallerFollowUp.deleteMany({});
      const deletedTelecallerLogs = await tx.telecallerCallLog.deleteMany({});
      const deletedVouchers = await tx.voucher.deleteMany({});
      const deletedAuditLogs = await tx.auditLog.deleteMany({});

      // Reset customer & supplier opening/outstanding balances to 0 so sync won't re-create opening vouchers
      await tx.customer.updateMany({
        data: {
          openingBalance: new Prisma.Decimal(0),
          outstandingAmount: new Prisma.Decimal(0),
        },
      });
      await tx.supplier.updateMany({
        data: {
          openingBalance: new Prisma.Decimal(0),
        },
      });

      if (resetStockBalances) {
        await tx.rawMaterial.updateMany({
          data: {
            onHandQty: new Prisma.Decimal(0),
            reservedQty: new Prisma.Decimal(0),
          },
        });
        await tx.finishedGoodsStock.updateMany({
          data: { onHandQty: new Prisma.Decimal(0) },
        });
        await tx.salesProductStock.updateMany({
          data: { onHandQty: new Prisma.Decimal(0) },
        });
      }

      return {
        deletedCounts: {
          vouchers: deletedVouchers.count,
          salesInvoices: deletedSalesInvoices.count,
          salesOrders: deletedSalesOrders.count,
          grnInvoices: deletedGrnInvoices.count,
          purchaseOrders: deletedPurchaseOrders.count,
          salesReturns: deletedSalesReturns.count,
          purchaseReturns: deletedPurchaseReturns.count,
          expenses: deletedExpenses.count,
          pettyCashEntries: deletedPettyCash.count,
          productionOrders: deletedProductionOrders.count,
          stockJournals: deletedStockJournals.count,
          stockAdjustments: deletedStockAdjustments.count,
          payrollRuns: deletedPayrollRuns.count,
          salesRepEntries: deletedSalesRepEntries.count,
          telecallerLogs: deletedTelecallerLogs.count,
          auditLogs: deletedAuditLogs.count,
        },
        carriedForwardLedgersCount: 0,
      };
    },
    { maxWait: 20000, timeout: 180000 }
  );
}
