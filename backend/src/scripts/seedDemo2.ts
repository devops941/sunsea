import { TechnologyType, EmployeeCategory, SalaryType } from "@prisma/client";
import { livePrisma } from "../config/prisma";
import { DemoDatasetConfig, runDemoSeed } from "./demoSeedEngine";

const demo2Config: DemoDatasetConfig = {
  label: "Demo Dataset 2 — Kaizen Polymer Industries",
  tag: "D2",
  dateAnchor: {
    fyName: "FY 2026-27",
    fyStart: "2026-04-01",
    fyEnd: "2027-03-31",
    closedFyName: "FY 2025-26",
    closedFyStart: "2025-04-01",
    closedFyEnd: "2026-03-31",
    monthPeriod: "2026-12",
    baseDate: "2026-12-05",
  },
  company: {
    name: "Kaizen Polymer Industries",
    legalName: "Kaizen Polymer Industries LLP",
    code: "KAIZEN-02",
    gstin: "33AAFCK7788M1Z9",
    pan: "AAFCK7788M",
    email: "finance@kaizenpolymers.in",
    phone: "0422-2498800",
    address: {
      line1: "No. 88, Kurichi SIDCO Industrial Park",
      city: "Coimbatore",
      state: "Tamil Nadu",
      pincode: "641021",
    },
    invoicePrefix: "KPI",
    branchName: "Coimbatore Extrusion Unit",
    branchCode: "HO-CBE",
  },
  customers: [
    {
      code: "CUS-2001",
      name: "Bharath Paint & Coatings Ltd",
      phone: "9894055101",
      email: "buying@bharathpaints.in",
      gstin: "33AABCB8181K1Z3",
      city: "Erode",
      state: "Tamil Nadu",
      pincode: "638001",
      creditLimit: 850000,
      creditDays: 45,
      openingBalance: 120000,
    },
    {
      code: "CUS-2002",
      name: "Trichy Lube Distributors",
      phone: "9894055102",
      email: "accounts@trichylubes.in",
      gstin: "33AABCT9191L1Z5",
      city: "Tiruchirappalli",
      state: "Tamil Nadu",
      pincode: "620001",
      creditLimit: 450000,
      creditDays: 30,
      openingBalance: 32500,
    },
    {
      code: "CUS-2003",
      name: "Salem Aqua Farm Supply",
      phone: "9894055103",
      email: "orders@salemaqua.in",
      gstin: "33AABCS1212N1Z7",
      city: "Salem",
      state: "Tamil Nadu",
      pincode: "636004",
      creditLimit: 300000,
      creditDays: 15,
      openingBalance: 9000,
    },
  ],
  suppliers: [
    {
      code: "SUP-2001",
      name: "Haldia PetroChem South Depot",
      phone: "9894155201",
      email: "sales@haldiasouth.in",
      gstNumber: "33AABCH7777P1Z2",
      city: "Chennai",
      state: "Tamil Nadu",
      pincode: "600081",
      creditDays: 45,
      openingBalance: 95000,
    },
    {
      code: "SUP-2002",
      name: "Kovai Additive & UV Stabilizers",
      phone: "9894155202",
      email: "desk@kovaiadditives.in",
      gstNumber: "33AABCK8888Q1Z4",
      city: "Coimbatore",
      state: "Tamil Nadu",
      pincode: "641009",
      creditDays: 30,
      openingBalance: 22000,
    },
  ],
  rawMaterials: [
    { id: "RM-LLDPE-11", name: "LLDPE Roto-Mould Powder", openingStock: 4200, standardCost: 124, reorderLevel: 800 },
    { id: "RM-HD-12", name: "High-Density Drum Resin UV", openingStock: 3100, standardCost: 118, reorderLevel: 600 },
    { id: "RM-BLK-13", name: "Carbon Black Pigment Masterbatch", openingStock: 650, standardCost: 245, reorderLevel: 150 },
  ],
  products: [
    { code: "PRD-50L-DRM", name: "50L Narrow Mouth Blue Drum", capacityLitres: 50, weightPerPiece: 2100, rate: 410, minimumQty: 60, openingStock: 260 },
    { code: "PRD-10L-BKT", name: "10L Heavy Paint Pail Bucket", capacityLitres: 10, weightPerPiece: 480, rate: 92, minimumQty: 180, openingStock: 740 },
    { code: "PRD-2L-CAN", name: "2L Agricultural Pesticide Can", capacityLitres: 2, weightPerPiece: 140, rate: 36, minimumQty: 400, openingStock: 1150 },
  ],
  salesProducts: [
    { code: "SP-50L-ASSY", name: "50L Drum + Bung + Clamp Ring Set", rate: 445, openingStock: 95 },
    { code: "SP-10L-ASSY", name: "10L Paint Pail + Snap Lid Assembly", rate: 102, openingStock: 210 },
  ],
  machines: [
    { id: "MC-BM-200", code: "BM-200D", name: "Double Station Drum Blow 200L", technology: TechnologyType.BLOW_MOULDING, capacityPerHour: 22 },
    { id: "MC-IM-320", code: "IM-320P", name: "Bucket Injection Press 320T", technology: TechnologyType.INJECTION_MOULDING, capacityPerHour: 85 },
  ],
  employees: [
    { code: "KP-101", fullName: "Aravind Rajagopal", email: "aravind@kaizenpolymers.in", mobile: "9894200101", designation: "Territory Sales Head", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 38000, deptIdx: 1 },
    { code: "KP-102", fullName: "Keerthana Balasubramaniam", email: "keerthana@kaizenpolymers.in", mobile: "9894200102", designation: "Lead Telecaller Coordinator", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 23000, deptIdx: 1 },
    { code: "KP-103", fullName: "Murugesan Palanisamy", email: "murugesan@kaizenpolymers.in", mobile: "9894200103", designation: "Drum Plant Technician", category: EmployeeCategory.labour, salaryType: SalaryType.daily, monthlySalary: 21000, deptIdx: 0 },
    { code: "KP-104", fullName: "Prakash Loganathan", email: "prakash@kaizenpolymers.in", mobile: "9894200104", designation: "Channel Sales Rep", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 27000, deptIdx: 1 },
    { code: "KP-105", fullName: "Nandhini Velusamy", email: "nandhini@kaizenpolymers.in", mobile: "9894200105", designation: "Inventory & QC Officer", category: EmployeeCategory.office_staff, salaryType: SalaryType.monthly, monthlySalary: 25000, deptIdx: 2 },
  ],
  financialAmounts: {
    cashOpening: 115000,
    bankOpening: 925000,
    invoice1Qty: [80],
    invoice2Qty: [150, 220],
    po1Qty: 950,
    po2Qty: 550,
    expense1Amount: 42000,
    expense2Amount: 24800,
    pettyInAmount: 15000,
    pettyOutAmount: 3850,
    advance1Amount: 12000,
    advance1Recovered: 4500,
    advance2Amount: 6000,
  },
};

runDemoSeed(demo2Config)
  .catch((err) => {
    console.error("❌ Failed seeding Demo Dataset 2:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await livePrisma.$disconnect();
  });
