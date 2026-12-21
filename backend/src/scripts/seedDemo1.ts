import { TechnologyType, EmployeeCategory, SalaryType } from "@prisma/client";
import { livePrisma } from "../config/prisma";
import { DemoDatasetConfig, runDemoSeed } from "./demoSeedEngine";

const demo1Config: DemoDatasetConfig = {
  label: "Demo Dataset 1 — Sunsea PolyPack Pvt Ltd",
  tag: "D1",
  dateAnchor: {
    fyName: "FY 2026-27",
    fyStart: "2026-04-01",
    fyEnd: "2027-03-31",
    closedFyName: "FY 2025-26",
    closedFyStart: "2025-04-01",
    closedFyEnd: "2026-03-31",
    monthPeriod: "2026-11",
    baseDate: "2026-11-09",
  },
  company: {
    name: "Sunsea PolyPack Pvt Ltd",
    legalName: "Sunsea PolyPack Private Limited",
    code: "SUNSEA-01",
    gstin: "33AABCS1429B1Z5",
    pan: "AABCS1429B",
    email: "accounts@sunseapolypack.in",
    phone: "044-26254411",
    address: {
      line1: "Plot 42, Ambattur Industrial Estate",
      city: "Chennai",
      state: "Tamil Nadu",
      pincode: "600058",
    },
    invoicePrefix: "INV",
    branchName: "Ambattur Main Plant",
    branchCode: "HO-CHN",
  },
  customers: [
    {
      code: "CUS-1001",
      name: "Apex Agro Oils & Foods",
      phone: "9840123401",
      email: "orders@apexagro.in",
      gstin: "33AABCA1111A1Z2",
      city: "Chennai",
      state: "Tamil Nadu",
      pincode: "600001",
      creditLimit: 500000,
      creditDays: 30,
      openingBalance: 45000,
    },
    {
      code: "CUS-1002",
      name: "Meenakshi Chemical Agencies",
      phone: "9840123402",
      email: "purchase@meenakshichem.in",
      gstin: "33AABCM2222B1Z4",
      city: "Madurai",
      state: "Tamil Nadu",
      pincode: "625001",
      creditLimit: 350000,
      creditDays: 21,
      openingBalance: 18000,
    },
    {
      code: "CUS-1003",
      name: "Kongu Dairy & Beverages",
      phone: "9840123403",
      email: "supply@kongudairy.in",
      gstin: "33AABCK3333C1Z6",
      city: "Coimbatore",
      state: "Tamil Nadu",
      pincode: "641001",
      creditLimit: 400000,
      creditDays: 30,
      openingBalance: 0,
    },
  ],
  suppliers: [
    {
      code: "SUP-1001",
      name: "Reliance Polymer Trade Hub",
      phone: "9840223401",
      email: "dispatch@rptpolymers.in",
      gstNumber: "33AABCR5555D1Z8",
      city: "Chennai",
      state: "Tamil Nadu",
      pincode: "600019",
      creditDays: 30,
      openingBalance: 60000,
    },
    {
      code: "SUP-1002",
      name: "South India Masterbatch Co",
      phone: "9840223402",
      email: "billing@simasterbatch.in",
      gstNumber: "33AABCS6666E1Z1",
      city: "Hosur",
      state: "Tamil Nadu",
      pincode: "635109",
      creditDays: 15,
      openingBalance: 15000,
    },
  ],
  rawMaterials: [
    { id: "RM-HDPE-01", name: "HDPE Blow Grade Virgin Granules", openingStock: 2500, standardCost: 112, reorderLevel: 500 },
    { id: "RM-PP-02", name: "PP Copolymer Injection Resin", openingStock: 1800, standardCost: 108, reorderLevel: 400 },
    { id: "RM-MB-03", name: "Food-Grade White Masterbatch", openingStock: 400, standardCost: 210, reorderLevel: 100 },
  ],
  products: [
    { code: "PRD-20L-CAN", name: "20L HDPE Chemical Jerrycan (Blue)", capacityLitres: 20, weightPerPiece: 850, rate: 145, minimumQty: 100, openingStock: 420 },
    { code: "PRD-5L-JAR", name: "5L Wide Mouth Edible Oil Jar", capacityLitres: 5, weightPerPiece: 220, rate: 48, minimumQty: 250, openingStock: 900 },
    { code: "PRD-1L-BTL", name: "1L Coolant Handle Bottle", capacityLitres: 1, weightPerPiece: 95, rate: 24, minimumQty: 500, openingStock: 1500 },
  ],
  salesProducts: [
    { code: "SP-20L-KIT", name: "20L Jerrycan + Tamper Cap Kit", rate: 155, openingStock: 120 },
    { code: "SP-5L-KIT", name: "5L Edible Jar + Inner Seal Pack", rate: 52, openingStock: 300 },
  ],
  machines: [
    { id: "MC-BM-100", code: "BM-100L", name: "Blow Moulding 100L Heavy", technology: TechnologyType.BLOW_MOULDING, capacityPerHour: 35 },
    { id: "MC-IM-180", code: "IM-180T", name: "Injection Moulding 180T Servo", technology: TechnologyType.INJECTION_MOULDING, capacityPerHour: 120 },
  ],
  employees: [
    { code: "EMP-001", fullName: "Karthik Subramanian", email: "karthik@sunseapolypack.in", mobile: "9841000101", designation: "Regional Sales Lead", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 32000, deptIdx: 1 },
    { code: "EMP-002", fullName: "Priya Narayanan", email: "priya@sunseapolypack.in", mobile: "9841000102", designation: "Senior Telecaller Executive", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 20000, deptIdx: 1 },
    { code: "EMP-003", fullName: "Senthil Kumar R", email: "senthil@sunseapolypack.in", mobile: "9841000103", designation: "Senior Machine Operator", category: EmployeeCategory.labour, salaryType: SalaryType.daily, monthlySalary: 19500, deptIdx: 0 },
    { code: "EMP-004", fullName: "Vigneshwaran M", email: "vignesh@sunseapolypack.in", mobile: "9841000104", designation: "Field Sales Officer", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 24000, deptIdx: 1 },
    { code: "EMP-005", fullName: "Divya Bharathi S", email: "divya@sunseapolypack.in", mobile: "9841000105", designation: "Stores & Dispatch Coordinator", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 21000, deptIdx: 2 },
  ],
  financialAmounts: {
    cashOpening: 75000,
    bankOpening: 480000,
    invoice1Qty: [150],
    invoice2Qty: [200, 120],
    po1Qty: 600,
    po2Qty: 400,
    expense1Amount: 28000,
    expense2Amount: 16500,
    pettyInAmount: 10000,
    pettyOutAmount: 2450,
    advance1Amount: 8000,
    advance1Recovered: 3000,
    advance2Amount: 4000,
  },
};

runDemoSeed(demo1Config)
  .catch((err) => {
    console.error("❌ Failed seeding Demo Dataset 1:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await livePrisma.$disconnect();
  });
