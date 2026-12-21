import "dotenv/config";
import bcrypt from "bcryptjs";
import {
  AdjustmentStatus,
  BusinessPlaceType,
  CategoryType,
  DiscountType,
  Employee,
  EmployeeCategory,
  EmployeeStatus,
  EmployeeType,
  EodItemCategory,
  FollowUpStatus,
  Gender,
  ItemCategoryType,
  LedgerType,
  MachineStatus,
  MachineType,
  MaritalStatus,
  ProductType,
  SalaryType,
  SalesOrderStatus,
  Status,
  StockJournalItemType,
  StockJournalSide,
  StockJournalStatus,
  StockJournalType,
  StoreCategory,
  TechnologyType,
  TelecallerCallStatus,
  UserStatus,
  VoucherType,
  WastageStatus,
  WastageType,
} from "@prisma/client";
import { livePrisma } from "../config/prisma";
import { bootstrapAdmin } from "../utils/bootstrapAdmin";
import { accountsService } from "../modules/accounts/accounts.service";

export interface DemoDatasetConfig {
  label: string;
  tag: string;
  dateAnchor: {
    fyName: string;
    fyStart: string;
    fyEnd: string;
    closedFyName: string;
    closedFyStart: string;
    closedFyEnd: string;
    monthPeriod: string;
    baseDate: string;
  };
  company: {
    name: string;
    legalName: string;
    code: string;
    gstin: string;
    pan: string;
    email: string;
    phone: string;
    address: {
      line1: string;
      city: string;
      state: string;
      pincode: string;
    };
    invoicePrefix: string;
    branchName: string;
    branchCode: string;
  };
  customers: Array<{
    code: string;
    name: string;
    phone: string;
    email: string;
    gstin: string;
    city: string;
    state: string;
    pincode: string;
    creditLimit: number;
    creditDays: number;
    openingBalance: number;
  }>;
  suppliers: Array<{
    code: string;
    name: string;
    phone: string;
    email: string;
    gstNumber: string;
    city: string;
    state: string;
    pincode: string;
    creditDays: number;
    openingBalance: number;
  }>;
  rawMaterials: Array<{
    id: string;
    name: string;
    openingStock: number;
    standardCost: number;
    reorderLevel: number;
  }>;
  products: Array<{
    code: string;
    name: string;
    capacityLitres: number;
    weightPerPiece: number;
    rate: number;
    minimumQty: number;
    openingStock: number;
  }>;
  salesProducts: Array<{
    code: string;
    name: string;
    rate: number;
    openingStock: number;
  }>;
  machines: Array<{
    id: string;
    code: string;
    name: string;
    technology: TechnologyType;
    capacityPerHour: number;
  }>;
  employees: Array<{
    code: string;
    fullName: string;
    email: string;
    mobile: string;
    designation: string;
    category: EmployeeCategory;
    salaryType: SalaryType;
    monthlySalary: number;
    deptIdx: number;
  }>;
  financialAmounts: {
    cashOpening: number;
    bankOpening: number;
    invoice1Qty: number[];
    invoice2Qty: number[];
    po1Qty: number;
    po2Qty: number;
    expense1Amount: number;
    expense2Amount: number;
    pettyInAmount: number;
    pettyOutAmount: number;
    advance1Amount: number;
    advance1Recovered: number;
    advance2Amount: number;
  };
}

function d(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function addDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function clearLiveDatabaseKeepingBackups() {
  const restoreSchemas: { schema_name: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT schema_name
    FROM information_schema.schemata
    WHERE schema_name LIKE 'sunsea_restore_%'
  `);
  for (const row of restoreSchemas) {
    if (/^[a-zA-Z0-9_]+$/.test(row.schema_name)) {
      await livePrisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`);
    }
  }

  const tables: { tablename: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `);

  if (tables.length > 0) {
    const quotedList = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
    await livePrisma.$executeRawUnsafe(`TRUNCATE TABLE ${quotedList} RESTART IDENTITY CASCADE`);
  }
}

export async function runDemoSeed(cfg: DemoDatasetConfig) {
  console.log(`\n🚀 Seeding ${cfg.label} (${cfg.tag}) across ALL Sunsea ERP modules...`);

  await clearLiveDatabaseKeepingBackups();
  console.log("  ✔ Truncated existing live tables cleanly (local .DAT backups preserved)");

  // 1. Bootstrap Super Admin, Role & 387 Permissions
  await bootstrapAdmin(livePrisma);
  await bootstrapAdmin(livePrisma);
  const admin = await livePrisma.admin.findFirst();
  const adminRole = await livePrisma.role.findFirst({ where: { code: "ROLE_ADMIN" } });
  const createdById = admin ? String(admin.id) : "1";

  // 2. System Ledgers + RE-001 + Extra Expense Ledgers
  await accountsService.ensureSystemLedgersExist(livePrisma);
  const retainedLedger = await livePrisma.accountLedger.upsert({
    where: { code: "RE-001" },
    update: {},
    create: {
      code: "RE-001",
      name: "Retained Earnings (FY Rollover P&L)",
      type: LedgerType.EQUITY,
      group: "Reserves & Surplus",
      isActive: true,
    },
  });
  const rentLedger = await livePrisma.accountLedger.create({
    data: {
      code: "EXP-RENT-001",
      name: "Factory Rent Expense",
      type: LedgerType.EXPENSE,
      group: "Indirect Expenses",
    },
  });
  const elecLedger = await livePrisma.accountLedger.create({
    data: {
      code: "EXP-ELEC-001",
      name: "Power & Electricity Charges",
      type: LedgerType.EXPENSE,
      group: "Indirect Expenses",
    },
  });

  const cashLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "CASH-001" } });
  const bankLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "BANK-001" } });
  const eqLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "EQ-001" } });
  const salesLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "SALES-001" } });
  const purchLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "PURCH-001" } });
  const salesRetLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "SRT-001" } });
  const purchRetLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "PRT-001" } });
  const pettyCashLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "PCASH-001" } });
  const cgstLiaLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "CGST-LIA-001" } });
  const sgstLiaLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "SGST-LIA-001" } });
  const cgstRecLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "CGST-REC-001" } });
  const sgstRecLedger = await livePrisma.accountLedger.findUniqueOrThrow({ where: { code: "SGST-REC-001" } });

  // Post Opening Capital Balance Voucher for Cash & Bank
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-OB-0001`,
      type: VoucherType.JOURNAL,
      date: d(cfg.dateAnchor.fyStart),
      narration: `Opening Cash & Bank Capital Balances (${cfg.label})`,
      createdBy: createdById,
      items: {
        create: [
          {
            debitLedgerId: cashLedger.id,
            debitAmount: cfg.financialAmounts.cashOpening,
            narration: "Opening Cash in Hand",
          },
          {
            debitLedgerId: bankLedger.id,
            debitAmount: cfg.financialAmounts.bankOpening,
            narration: "Opening HDFC Current A/c",
          },
          {
            creditLedgerId: eqLedger.id,
            creditAmount: cfg.financialAmounts.cashOpening + cfg.financialAmounts.bankOpening,
            narration: "Owner Capital / Opening Equity",
          },
        ],
      },
    },
  });

  // 3. Company, InvoiceSetting, BusinessPlace, AccountingPeriods, Routes, Settings
  const company = await livePrisma.company.create({
    data: {
      companyCode: cfg.company.code,
      companyName: cfg.company.name,
      legalName: cfg.company.legalName,
      shortName: cfg.tag,
      gstin: cfg.company.gstin,
      currencyCode: "INR",
      email: cfg.company.email,
      phone: cfg.company.phone,
      addressLine1: cfg.company.address.line1,
      city: cfg.company.address.city,
      state: cfg.company.address.state,
      zipcode: cfg.company.address.pincode,
      country: "India",
      isOnboarded: true,
      isActive: true,
    },
  });

  await livePrisma.invoiceSetting.create({
    data: {
      companyId: company.id,
      invoicePrefix: cfg.company.invoicePrefix,
      sequenceLength: 4,
      currentSequenceNumber: 3,
      financialYearStart: d(cfg.dateAnchor.fyStart),
      financialYearEnd: d(cfg.dateAnchor.fyEnd),
      autoFinancialYear: true,
      formatTemplate: "{PREFIX}-{FY}-{SEQ}",
    },
  });

  await livePrisma.systemSetting.create({
    data: { key: "ACTIVE_COMPANY_ID", value: company.id },
  });

  const headOffice = await livePrisma.businessPlace.create({
    data: {
      companyId: company.id,
      code: cfg.company.branchCode,
      name: cfg.company.branchName,
      type: BusinessPlaceType.FACTORY,
      gstPlaceCode: "33",
      phone: cfg.company.phone,
      email: cfg.company.email,
      isHeadOffice: true,
      isActive: true,
      address: cfg.company.address,
    },
  });

  await livePrisma.accountingPeriod.createMany({
    data: [
      {
        periodName: cfg.dateAnchor.closedFyName,
        startDate: d(cfg.dateAnchor.closedFyStart),
        endDate: d(cfg.dateAnchor.closedFyEnd),
        isClosed: true,
        closedAt: d(addDays(cfg.dateAnchor.closedFyEnd, 1)),
        closedBy: createdById,
        companyId: company.id,
      },
      {
        periodName: cfg.dateAnchor.fyName,
        startDate: d(cfg.dateAnchor.fyStart),
        endDate: d(cfg.dateAnchor.fyEnd),
        isClosed: false,
        companyId: company.id,
      },
    ],
  });

  await livePrisma.route.createMany({
    data: [
      { routeCode: `${cfg.tag}-RT-01`, routeName: "Chennai - Coimbatore Industrial Corridor" },
      { routeCode: `${cfg.tag}-RT-02`, routeName: "Madurai - Trichy Southern Belt" },
    ],
  });

  // 4. Departments, Shifts, Custom Role, Employees & Portal Users
  const deptProd = await livePrisma.department.create({
    data: { name: "Production & Moulding", description: "Blow & Injection floor operations" },
  });
  const deptSales = await livePrisma.department.create({
    data: { name: "Sales & Telecalling", description: "Field collections and customer retention" },
  });
  const deptStores = await livePrisma.department.create({
    data: { name: "Stores & Logistics", description: "Raw material & finished goods dispatch" },
  });
  const departments = [deptProd, deptSales, deptStores];

  const shiftDay = await livePrisma.shift.create({
    data: {
      shiftCode: `SH-DAY-${cfg.tag}`,
      shiftName: `Day Shift General (${cfg.tag})`,
      startTime: "08:00",
      endTime: "16:30",
      breakDuration: 30,
      gracePeriod: 10,
      isActive: true,
    },
  });
  const shiftNight = await livePrisma.shift.create({
    data: {
      shiftCode: `SH-NGT-${cfg.tag}`,
      shiftName: `Night Shift (${cfg.tag})`,
      startTime: "20:00",
      endTime: "04:30",
      breakDuration: 30,
      gracePeriod: 10,
      isActive: true,
    },
  });

  const operatorRole = await livePrisma.role.create({
    data: {
      code: `ROLE_STAFF_${cfg.tag}`,
      name: "Floor & Sales Staff",
      description: "Operational access to production, sales & inventory",
      isSystem: false,
    },
  });

  const passwordHash = await bcrypt.hash("Demo@123", 10);
  const employees: Employee[] = [];
  for (let i = 0; i < cfg.employees.length; i++) {
    const e = cfg.employees[i];
    const dept = departments[e.deptIdx % departments.length];
    const emp = await livePrisma.employee.create({
      data: {
        empCode: e.code,
        fullName: e.fullName,
        mobile: e.mobile,
        email: e.email,
        dateOfJoining: d(addDays(cfg.dateAnchor.fyStart, -120)),
        departmentId: dept.id,
        status: EmployeeStatus.active,
        gender: i % 2 === 0 ? Gender.male : Gender.female,
        dateOfBirth: d(`199${3 + i}-05-1${i}`),
        bloodGroup: i % 2 === 0 ? "O+" : "B+",
        maritalStatus: i % 2 === 0 ? MaritalStatus.married : MaritalStatus.single,
        personalMobile: e.mobile,
        emergencyContactName: `${e.fullName.split(" ")[0]} Guardian`,
        emergencyContactNumber: `98400112${10 + i}`,
        emergencyContactRelationship: "Family",
        fatherName: `Father of ${e.fullName.split(" ")[0]}`,
        aadhaarNumber: `4455667788${10 + i}`,
        panNumber: `ABCDP123${i}E`,
        permanentAddressLine1: `${12 + i}, Industrial Estate Road`,
        permanentCity: "Chennai",
        permanentState: "Tamil Nadu",
        permanentPincode: "600058",
        presentAddressLine1: `${12 + i}, Industrial Estate Road`,
        presentCity: "Chennai",
        presentState: "Tamil Nadu",
        presentPincode: "600058",
        designation: e.designation,
        employeeType: EmployeeType.permanent,
        employeeCategory: e.category,
        roleId: operatorRole.id,
        shiftId: i % 2 === 0 ? shiftDay.shiftCode : shiftNight.shiftCode,
        salaryType: e.salaryType,
        basicSalary: Math.round(e.monthlySalary * 0.6),
        grossSalary: e.monthlySalary,
        pfApplicable: true,
        pfNumber: `TN/MAS/${cfg.tag}/00${i + 1}`,
        uanNumber: `100998877${100 + i}`,
        esiApplicable: e.monthlySalary <= 21000,
        esiNumber: e.monthlySalary <= 21000 ? `51002233${10 + i}` : null,
        professionalTax: true,
        paymentMode: "BANK",
        bankName: "HDFC Bank",
        bankBranch: "Ambattur Industrial Estate",
        accountNumber: `501000889900${i + 1}`,
        ifscCode: "HDFC0001234",
        accountHolderName: e.fullName,
      },
    });
    employees.push(emp);
  }

  const staffUser1 = await livePrisma.user.create({
    data: {
      username: `manager_${cfg.tag.toLowerCase()}`,
      fullName: employees[0].fullName!,
      email: employees[0].email!,
      passwordHash,
      employeeId: employees[0].id,
      roleId: adminRole?.id ?? operatorRole.id,
      status: UserStatus.active,
    },
  });
  await livePrisma.user.create({
    data: {
      username: `tele_${cfg.tag.toLowerCase()}`,
      fullName: employees[1].fullName!,
      email: employees[1].email!,
      passwordHash,
      employeeId: employees[1].id,
      roleId: operatorRole.id,
      status: UserStatus.active,
    },
  });

  // 5. Customers & Suppliers (+ Addresses + Linked AccountLedgers)
  const custTypeWholesale = await livePrisma.customerType.create({
    data: { name: `Wholesale Distributor (${cfg.tag})` },
  });
  const custTypeRetail = await livePrisma.customerType.create({
    data: { name: `Retail & Direct Buyer (${cfg.tag})` },
  });
  const gradeA = await livePrisma.customerGrade.create({
    data: { name: `Grade A Priority (${cfg.tag})` },
  });
  const gradeB = await livePrisma.customerGrade.create({
    data: { name: `Grade B Standard (${cfg.tag})` },
  });

  const customers: Array<{ customer: any; ledger: any }> = [];
  for (let i = 0; i < cfg.customers.length; i++) {
    const c = cfg.customers[i];
    const customer = await livePrisma.customer.create({
      data: {
        companyId: company.id,
        customerCode: c.code,
        firmName: c.name,
        displayName: c.name,
        mobile: [{ label: "Primary Mobile Number", number: `+91${c.phone.replace(/\D/g, "").slice(-10)}` }],
        email: c.email,
        gstin: c.gstin,
        creditLimit: c.creditLimit,
        creditDays: c.creditDays,
        openingBalance: c.openingBalance,
        openingBalanceType: "DEBIT",
        outstandingAmount: c.openingBalance,
        customerTypeId: i === 0 ? custTypeWholesale.id : custTypeRetail.id,
        customerGradeId: i === 0 ? gradeA.id : gradeB.id,
        status: "Active",
        createdBy: createdById,
      },
    });
    const ledger = await livePrisma.accountLedger.create({
      data: {
        code: `DEBT-${c.code}`,
        name: `${c.name} (Customer)`,
        type: LedgerType.ASSET,
        group: "Sundry Debtors",
        customerId: customer.id,
      },
    });
    if (c.openingBalance > 0) {
      await livePrisma.voucher.create({
        data: {
          voucherNo: `${cfg.tag}-OBC-${i + 1}`,
          type: VoucherType.JOURNAL,
          date: d(cfg.dateAnchor.fyStart),
          narration: `Opening receivable balance for ${c.name}`,
          createdBy: createdById,
          items: {
            create: [
              { debitLedgerId: ledger.id, debitAmount: c.openingBalance, narration: "Customer opening balance" },
              { creditLedgerId: eqLedger.id, creditAmount: c.openingBalance, narration: "Opening balance offset" },
            ],
          },
        },
      });
    }
    await livePrisma.customerAddress.createMany({
      data: [
        {
          customerId: customer.id,
          label: "BILLING",
          state_code: "33",
          is_default: true,
          address: {
            line1: `${101 + i}, SIDCO Industrial Complex`,
            city: c.city,
            state: c.state,
            pincode: c.pincode,
          },
        },
        {
          customerId: customer.id,
          label: "SHIPPING",
          state_code: "33",
          is_default: false,
          address: {
            line1: `${201 + i}, Logistics Park Gate`,
            city: c.city,
            state: c.state,
            pincode: c.pincode,
          },
        },
      ],
    });
    customers.push({ customer, ledger });
  }

  const suppliers: Array<{ supplier: any; ledger: any }> = [];
  for (let i = 0; i < cfg.suppliers.length; i++) {
    const s = cfg.suppliers[i];
    const supplier = await livePrisma.supplier.create({
      data: {
        companyId: company.id,
        supplierCode: s.code,
        legalName: s.name,
        displayName: s.name,
        contactPerson: `${s.name.split(" ")[0]} Sales`,
        mobile: [{ label: "Primary Mobile Number", number: `+91${s.phone.replace(/\D/g, "").slice(-10)}` }],
        email: s.email,
        gstin: s.gstNumber,
        pan: s.gstNumber.slice(2, 12),
        billingAddressLine1: `${45 + i}, Petrochemical Park`,
        billingCity: s.city,
        billingState: s.state,
        billingPincode: s.pincode,
        stateCode: "33",
        openingBalance: s.openingBalance,
        openingBalanceType: "CREDIT",
        status: "Active",
        createdBy: createdById,
      },
    });
    const ledger = await livePrisma.accountLedger.create({
      data: {
        code: `CRED-${s.code}`,
        name: `${s.name} (Supplier)`,
        type: LedgerType.LIABILITY,
        group: "Sundry Creditors",
        supplierId: supplier.id,
      },
    });
    if (s.openingBalance > 0) {
      await livePrisma.voucher.create({
        data: {
          voucherNo: `${cfg.tag}-OBS-${i + 1}`,
          type: VoucherType.JOURNAL,
          date: d(cfg.dateAnchor.fyStart),
          narration: `Opening payable balance for ${s.name}`,
          createdBy: createdById,
          items: {
            create: [
              { debitLedgerId: eqLedger.id, debitAmount: s.openingBalance, narration: "Opening balance offset" },
              { creditLedgerId: ledger.id, creditAmount: s.openingBalance, narration: "Supplier opening balance" },
            ],
          },
        },
      });
    }
    await livePrisma.supplierAddress.create({
      data: {
        supplierId: supplier.id,
        label: "OFFICE",
        state_code: "33",
        is_default: true,
        address: {
          line1: `${45 + i}, Petrochemical Park`,
          city: s.city,
          state: s.state,
          pincode: s.pincode,
        },
      },
    });
    suppliers.push({ supplier, ledger });
  }

  // 6. Inventory Masters: UOM, Categories, Locations, Stores, Machines, RawMaterials, Products, SalesProducts
  await livePrisma.unitOfMeasure.create({
    data: { uomCode: "KG", uomName: "Kilogram", description: "Weight in kilograms" },
  });
  const uomPcs = await livePrisma.unitOfMeasure.create({
    data: { uomCode: "PCS", uomName: "Pieces", description: "Discrete units" },
  });

  const catRm = await livePrisma.category.create({
    data: { code: `CAT-RM-${cfg.tag}`, name: "Polymer Resins & Masterbatch", type: CategoryType.RAW_MATERIAL },
  });
  const catProd = await livePrisma.category.create({
    data: { code: `CAT-PRD-${cfg.tag}`, name: "Industrial Moulded Containers", type: CategoryType.PRODUCT },
  });
  const catWaste = await livePrisma.category.create({
    data: { code: `CAT-WST-${cfg.tag}`, name: "Runner & Process Scrap", type: CategoryType.WASTAGE },
  });

  const locMain = await livePrisma.location.create({
    data: {
      locationId: `LOC-M1-${cfg.tag}`,
      locationCode: `LOC-M1-${cfg.tag}`,
      locationName: "Main Plant Block A",
      locationType: "PLANT",
      city: cfg.company.address.city,
      state: cfg.company.address.state,
      country: "India",
    },
  });
  const locFg = await livePrisma.location.create({
    data: {
      locationId: `LOC-FG-${cfg.tag}`,
      locationCode: `LOC-FG-${cfg.tag}`,
      locationName: "Finished Goods Bay B",
      locationType: "WAREHOUSE",
      city: cfg.company.address.city,
      state: cfg.company.address.state,
      country: "India",
    },
  });

  const rmStore = await livePrisma.store.create({
    data: {
      storeId: `STR-RM-${cfg.tag}`,
      storeCode: `RM-${cfg.tag}`,
      storeName: `${cfg.tag} Raw Material Store`,
      storeCategory: StoreCategory.RAW_MATERIAL,
      businessPlaceId: headOffice.id,
      locationId: locMain.locationId,
      inchargeId: employees[Math.min(4, employees.length - 1)]?.id,
    },
  });
  const fgStore = await livePrisma.store.create({
    data: {
      storeId: `STR-FG-${cfg.tag}`,
      storeCode: `FG-${cfg.tag}`,
      storeName: `${cfg.tag} Finished Goods Store`,
      storeCategory: StoreCategory.FINISHED_GOODS,
      businessPlaceId: headOffice.id,
      locationId: locFg.locationId,
      inchargeId: employees[Math.min(4, employees.length - 1)]?.id,
    },
  });
  const wasteStore = await livePrisma.store.create({
    data: {
      storeId: `STR-WST-${cfg.tag}`,
      storeCode: `WST-${cfg.tag}`,
      storeName: `${cfg.tag} Wastage & Regrind Store`,
      storeCategory: StoreCategory.WASTAGE,
      businessPlaceId: headOffice.id,
      locationId: locMain.locationId,
    },
  });

  const rmRack = await livePrisma.storeLocation.create({
    data: { storeId: rmStore.storeId, locationCode: "RACK-A1", locationType: "RACK", capacityQty: 5000, capacityUom: "KG" },
  });
  await livePrisma.storeLocation.createMany({
    data: [
      { storeId: fgStore.storeId, locationCode: "BAY-B1", locationType: "BAY", capacityQty: 3000, capacityUom: "PCS" },
      { storeId: wasteStore.storeId, locationCode: "SCRAP-S1", locationType: "BIN", capacityQty: 1000, capacityUom: "KG" },
    ],
  });

  const machines = [];
  for (const m of cfg.machines) {
    const machine = await livePrisma.machine.create({
      data: {
        machineId: m.id,
        machineName: m.name,
        machineType: MachineType.PRODUCTION,
        technologyType: m.technology,
        machineStatus: MachineStatus.RUNNING,
        businessPlaceId: headOffice.id,
        cycleTime: Math.max(10, Math.round(3600 / m.capacityPerHour)),
        manufacturer: "Windsor / Milacron India",
        modelNumber: m.code,
        isActive: true,
        createdBy: createdById,
      },
    });
    machines.push(machine);
  }

  const rawMaterials = [];
  for (let i = 0; i < cfg.rawMaterials.length; i++) {
    const rmCfg = cfg.rawMaterials[i];
    const sup = suppliers[i % suppliers.length].supplier;
    const rm = await livePrisma.rawMaterial.create({
      data: {
        rawMaterialId: rmCfg.id,
        materialName: rmCfg.name,
        baseUom: "KG",
        categoryId: catRm.id,
        onHandQty: rmCfg.openingStock,
        reorderLevel: rmCfg.reorderLevel,
        minimumStock: rmCfg.reorderLevel,
        rate: rmCfg.standardCost,
        storeId: rmStore.storeId,
        locationId: rmRack.id,
        status: "Active",
        createdBy: createdById,
      },
    });
    await livePrisma.rawMaterialTransaction.create({
      data: {
        storeId: rmStore.storeId,
        rawMaterialId: rm.rawMaterialId,
        txnType: "OPENING",
        qty: rmCfg.openingStock,
        txnDateTime: d(cfg.dateAnchor.fyStart),
        remarks: `Opening stock (${cfg.label})`,
      },
    });
    await livePrisma.supplierMaterialPrice.create({
      data: {
        supplierId: sup.id,
        rawMaterialId: rm.rawMaterialId,
        price: rmCfg.standardCost,
        validFrom: d(cfg.dateAnchor.fyStart),
      },
    });
    rawMaterials.push(rm);
  }

  const products = [];
  for (let i = 0; i < cfg.products.length; i++) {
    const pCfg = cfg.products[i];
    const prod = await livePrisma.product.create({
      data: {
        productCode: pCfg.code,
        productName: pCfg.name,
        description: `${pCfg.name} - Industrial Grade`,
        uomId: uomPcs.id,
        categoryId: catProd.id,
        capacityLitres: pCfg.capacityLitres,
        weightPerPiece: pCfg.weightPerPiece,
        weightUom: "g",
        rate: pCfg.rate,
        minimumQty: String(pCfg.minimumQty),
        productType: ProductType.PRODUCTION,
        isActive: true,
        createdBy: createdById,
      },
    });
    await livePrisma.billOfMaterial.createMany({
      data: [
        {
          productId: prod.id,
          rawMaterialId: rawMaterials[i % rawMaterials.length].rawMaterialId,
          requiredQuantity: Number((pCfg.weightPerPiece / 1000).toFixed(3)),
          percentage: 95,
          uom: "KG",
          remarks: "Primary polymer base",
        },
        {
          productId: prod.id,
          rawMaterialId: rawMaterials[rawMaterials.length - 1].rawMaterialId,
          requiredQuantity: Number(((pCfg.weightPerPiece / 1000) * 0.05).toFixed(3)),
          percentage: 5,
          uom: "KG",
          remarks: "Color masterbatch",
        },
      ],
    });
    await livePrisma.productionStep.createMany({
      data: [
        { productId: prod.id, stepOrder: 1, stepKey: "DRYING_MIXING" },
        { productId: prod.id, stepOrder: 2, stepKey: "MOULDING_COOLING" },
        { productId: prod.id, stepOrder: 3, stepKey: "QC_PACKING" },
      ],
    });
    await livePrisma.finishedGoodsStock.create({
      data: {
        storeId: fgStore.storeId,
        productItemId: prod.id,
        onHandQty: pCfg.openingStock,
      },
    });
    await livePrisma.finishedGoodsTransaction.create({
      data: {
        txnDateTime: d(cfg.dateAnchor.fyStart),
        storeId: fgStore.storeId,
        productItemId: prod.id,
        txnType: "OPENING",
        qty: pCfg.openingStock,
        remarks: `Opening FG stock (${cfg.label})`,
      },
    });
    products.push(prod);
  }

  const salesProducts = [];
  for (let i = 0; i < cfg.salesProducts.length; i++) {
    const spCfg = cfg.salesProducts[i];
    const sp = await livePrisma.salesProduct.create({
      data: {
        salesProductCode: spCfg.code,
        salesProductName: spCfg.name,
        description: `${spCfg.name} - Ready Assembly Kit`,
        rate: spCfg.rate,
        isActive: true,
        createdBy: createdById,
      },
    });
    await livePrisma.salesProductComponent.create({
      data: {
        salesProductId: sp.id,
        componentProductId: products[i % products.length].id,
        quantity: 1,
      },
    });
    await livePrisma.salesProductStock.create({
      data: {
        storeId: fgStore.storeId,
        salesProductId: sp.id,
        onHandQty: spCfg.openingStock,
      },
    });
    salesProducts.push(sp);
  }

  // Stock Adjustment + Stock Journal
  await livePrisma.stockAdjustment.create({
    data: {
      adjustmentNumber: `${cfg.tag}-ADJ-001`,
      adjustmentDate: d(addDays(cfg.dateAnchor.baseDate, 1)),
      adjustmentType: "STOCK_INCREASE",
      reason: "Physical cycle count variance adjustment",
      status: AdjustmentStatus.APPROVED,
      approvedBy: createdById,
      approvedAt: d(addDays(cfg.dateAnchor.baseDate, 1)),
      createdBy: createdById,
      items: {
        create: [
          {
            itemType: ItemCategoryType.RAW_MATERIAL,
            rawMaterialId: rawMaterials[0].rawMaterialId,
            storeId: rmStore.storeId,
            currentQty: cfg.rawMaterials[0].openingStock,
            adjustedQty: cfg.rawMaterials[0].openingStock + 25,
            difference: 25,
            unitCost: cfg.rawMaterials[0].standardCost,
            remarks: "Verified extra bag in Rack A1",
          },
        ],
      },
    },
  });
  await livePrisma.rawMaterial.update({
    where: { rawMaterialId: rawMaterials[0].rawMaterialId },
    data: { onHandQty: { increment: 25 } },
  });

  await livePrisma.stockJournal.create({
    data: {
      companyId: company.id,
      journalNo: `${cfg.tag}-SJ-001`,
      journalDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      journalType: StockJournalType.CONVERSION,
      status: StockJournalStatus.POSTED,
      narration: "Trial conversion batch to finished sample",
      createdBy: createdById,
      items: {
        create: [
          {
            side: StockJournalSide.SOURCE,
            itemType: StockJournalItemType.RAW_MATERIAL,
            rawMaterialId: rawMaterials[0].rawMaterialId,
            storeId: rmStore.storeId,
            uom: "KG",
            quantity: 10,
            rate: cfg.rawMaterials[0].standardCost,
            amount: 10 * cfg.rawMaterials[0].standardCost,
          },
          {
            side: StockJournalSide.DESTINATION,
            itemType: StockJournalItemType.FINISHED_GOOD,
            productItemId: products[0].id,
            storeId: fgStore.storeId,
            uom: "PCS",
            quantity: 5,
            rate: cfg.products[0].rate,
            amount: 5 * cfg.products[0].rate,
          },
        ],
      },
    },
  });

  // 7. Purchase Orders -> GRN Invoices -> Purchase Return -> Double Entry Vouchers
  const sup1 = suppliers[0];
  const sup2 = suppliers[1 % suppliers.length];
  const po1Price = cfg.rawMaterials[0].standardCost;
  const po1Qty = cfg.financialAmounts.po1Qty;
  const po1Sub = po1Qty * po1Price;
  const po1Tax = Number((po1Sub * 0.18).toFixed(2));
  const po1Total = po1Sub + po1Tax;

  const po1 = await livePrisma.purchaseOrder.create({
    data: {
      poNumber: `${cfg.tag}-PO-0001`,
      poDate: d(addDays(cfg.dateAnchor.baseDate, 1)),
      expectedDeliveryDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
      supplierId: sup1.supplier.id,
      storeId: rmStore.storeId,
      companyId: company.id,
      status: "RECEIVED",
      billingAddressLine1: cfg.company.address.line1,
      billingCity: cfg.company.address.city,
      billingState: cfg.company.address.state,
      billingPincode: cfg.company.address.pincode,
      shippingAddressLine1: cfg.company.address.line1,
      shippingCity: cfg.company.address.city,
      shippingState: cfg.company.address.state,
      shippingPincode: cfg.company.address.pincode,
      subtotal: po1Sub,
      totalTax: po1Tax,
      totalCgst: Number((po1Tax / 2).toFixed(2)),
      totalSgst: Number((po1Tax / 2).toFixed(2)),
      netAmount: po1Total,
      remarks: "Confirmed polymer batch received in good condition",
      createdBy: createdById,
      items: {
        create: [
          {
            productId: rawMaterials[0].rawMaterialId,
            uom: "KG",
            quantity: po1Qty,
            receivedQty: po1Qty,
            unitPrice: po1Price,
            tax: 18,
            taxableAmount: po1Sub,
            cgstRate: 9,
            cgstAmount: Number((po1Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((po1Tax / 2).toFixed(2)),
            lineTotal: po1Total,
          },
        ],
      },
    },
  });

  const po2Price = cfg.rawMaterials[1].standardCost;
  const po2Qty = cfg.financialAmounts.po2Qty;
  const po2Sub = po2Qty * po2Price;
  const po2Tax = Number((po2Sub * 0.18).toFixed(2));
  await livePrisma.purchaseOrder.create({
    data: {
      poNumber: `${cfg.tag}-PO-0002`,
      poDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
      expectedDeliveryDate: d(addDays(cfg.dateAnchor.baseDate, 14)),
      supplierId: sup2.supplier.id,
      storeId: rmStore.storeId,
      companyId: company.id,
      status: "APPROVED",
      billingAddressLine1: cfg.company.address.line1,
      billingCity: cfg.company.address.city,
      billingState: cfg.company.address.state,
      billingPincode: cfg.company.address.pincode,
      shippingAddressLine1: cfg.company.address.line1,
      shippingCity: cfg.company.address.city,
      shippingState: cfg.company.address.state,
      shippingPincode: cfg.company.address.pincode,
      subtotal: po2Sub,
      totalTax: po2Tax,
      totalCgst: Number((po2Tax / 2).toFixed(2)),
      totalSgst: Number((po2Tax / 2).toFixed(2)),
      netAmount: po2Sub + po2Tax,
      remarks: "Scheduled replenishment order",
      createdBy: createdById,
      items: {
        create: [
          {
            productId: rawMaterials[1].rawMaterialId,
            uom: "KG",
            quantity: po2Qty,
            receivedQty: 0,
            unitPrice: po2Price,
            tax: 18,
            taxableAmount: po2Sub,
            cgstRate: 9,
            cgstAmount: Number((po2Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((po2Tax / 2).toFixed(2)),
            lineTotal: po2Sub + po2Tax,
          },
        ],
      },
    },
  });

  const grn1Paid = Math.round(po1Total * 0.6);
  const grn1 = await livePrisma.grnInvoice.create({
    data: {
      grnNumber: `${cfg.tag}-GRN-0001`,
      invoiceNo: `SUP-${cfg.tag}-991`,
      grnDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
      receiveDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
      billDueDate: d(addDays(cfg.dateAnchor.baseDate, 33)),
      supplierId: sup1.supplier.id,
      poId: po1.id,
      storeId: rmStore.storeId,
      companyId: company.id,
      billingAddressLine1: cfg.company.address.line1,
      billingCity: cfg.company.address.city,
      billingState: cfg.company.address.state,
      billingPincode: cfg.company.address.pincode,
      shippingAddressLine1: cfg.company.address.line1,
      shippingCity: cfg.company.address.city,
      shippingState: cfg.company.address.state,
      shippingPincode: cfg.company.address.pincode,
      updateStock: true,
      paymentStatus: "Partial",
      paymentMethod: "BANK",
      referenceNumber: `NEFT-${cfg.tag}-1001`,
      paymentDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
      subtotal: po1Sub,
      totalTax: po1Tax,
      totalCgst: Number((po1Tax / 2).toFixed(2)),
      totalSgst: Number((po1Tax / 2).toFixed(2)),
      netAmount: po1Total,
      openingBalance: sup1.supplier.openingBalance,
      closingBalance: Number(sup1.supplier.openingBalance) + po1Total - grn1Paid,
      remarks: "Received at RM Store Gate 1",
      createdBy: createdById,
      payments: [{ method: "BANK", amount: grn1Paid, date: addDays(cfg.dateAnchor.baseDate, 3) }],
      items: {
        create: [
          {
            productId: rawMaterials[0].rawMaterialId,
            description: rawMaterials[0].materialName,
            uom: "KG",
            quantity: po1Qty,
            unitPrice: po1Price,
            tax: 18,
            taxableAmount: po1Sub,
            cgstRate: 9,
            cgstAmount: Number((po1Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((po1Tax / 2).toFixed(2)),
            lineTotal: po1Total,
          },
        ],
      },
      paymentRecords: {
        create: [
          {
            amount: grn1Paid,
            paymentMethod: "BANK",
            referenceNumber: `NEFT-${cfg.tag}-1001`,
            paymentDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
            recordedBy: createdById,
            voucherPosted: true,
          },
        ],
      },
    },
  });
  await livePrisma.rawMaterial.update({
    where: { rawMaterialId: rawMaterials[0].rawMaterialId },
    data: { onHandQty: { increment: po1Qty } },
  });

  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-PUR-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 3)),
      type: VoucherType.PURCHASE,
      narration: `Purchase Invoice ${grn1.grnNumber} from ${sup1.supplier.legalName}`,
      refDocType: "GRN_INVOICE",
      refDocId: grn1.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: purchLedger.id, debitAmount: po1Sub, narration: "Raw material purchase" },
          { debitLedgerId: cgstRecLedger.id, debitAmount: Number((po1Tax / 2).toFixed(2)), narration: "Input CGST 9%" },
          { debitLedgerId: sgstRecLedger.id, debitAmount: Number((po1Tax / 2).toFixed(2)), narration: "Input SGST 9%" },
          { creditLedgerId: sup1.ledger.id, creditAmount: po1Total, narration: `Payable to ${sup1.supplier.legalName}` },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-PAY-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 3)),
      type: VoucherType.PAYMENT,
      narration: `Part payment against ${grn1.grnNumber}`,
      refDocType: "GRN_INVOICE_PAY",
      refDocId: grn1.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: sup1.ledger.id, debitAmount: grn1Paid, narration: "Supplier payment" },
          { creditLedgerId: bankLedger.id, creditAmount: grn1Paid, narration: "Bank NEFT transfer" },
        ],
      },
    },
  });

  const pretQty = 15;
  const pretTotal = pretQty * po1Price;
  const pret = await livePrisma.purchaseReturn.create({
    data: {
      returnNo: `${cfg.tag}-PR-0001`,
      returnDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
      supplierId: sup1.supplier.id,
      grnInvoiceId: grn1.id,
      reason: "Moisture damaged bag returned",
      grandTotal: pretTotal,
      status: "APPROVED",
      narration: `Debit Note against ${grn1.grnNumber}`,
      companyId: company.id,
      createdBy: createdById,
      items: {
        create: [
          {
            rawMaterialId: rawMaterials[0].rawMaterialId,
            quantity: pretQty,
            unitPrice: po1Price,
            lineTotal: pretTotal,
            reason: "Seal broken on transit",
          },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-PRT-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 4)),
      type: VoucherType.PURCHASE_RETURN,
      narration: `Purchase Return ${pret.returnNo}`,
      refDocType: "PURCHASE_RETURN",
      refDocId: pret.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: sup1.ledger.id, debitAmount: pretTotal, narration: "Debit note reversal" },
          { creditLedgerId: purchRetLedger.id, creditAmount: pretTotal, narration: "Purchase return credit" },
        ],
      },
    },
  });

  // 8. Sales Orders + Quotations -> Sales Invoices -> Sales Return
  const cust1 = customers[0];
  const cust2 = customers[1];
  const so1Qty = cfg.financialAmounts.invoice1Qty[0];
  const so1Price = cfg.products[0].rate;
  const so1Sub = so1Qty * so1Price;
  const so1Tax = Number((so1Sub * 0.18).toFixed(2));
  const so1Grand = so1Sub + so1Tax;

  const so1 = await livePrisma.salesOrder.create({
    data: {
      orderNo: `${cfg.tag}-SO-0001`,
      orderDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      customerId: cust1.customer.id,
      mobile: cfg.customers[0].phone,
      status: SalesOrderStatus.INVOICED,
      subtotal: so1Sub,
      totalDiscount: 0,
      orderDiscountType: "PERCENT",
      orderDiscountValue: 0,
      totalTax: so1Tax,
      totalCgst: Number((so1Tax / 2).toFixed(2)),
      totalSgst: Number((so1Tax / 2).toFixed(2)),
      netAmount: so1Grand,
      orderSource: "SALES_REP",
      salesPersonName: employees[0].fullName,
      narration: "Confirmed order converted to Tax Invoice",
      createdBy: staffUser1.userId,
      sourceEmployeeId: employees[0].id,
      items: {
        create: [
          {
            productId: products[0].id,
            quantity: so1Qty,
            invoicedQty: so1Qty,
            unitPrice: so1Price,
            taxableAmount: so1Sub,
            cgstRate: 9,
            cgstAmount: Number((so1Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((so1Tax / 2).toFixed(2)),
            lineTotal: so1Grand,
          },
        ],
      },
    },
  });

  const qtSub = cfg.financialAmounts.invoice2Qty[0] * cfg.products[1].rate;
  const qtTax = Number(((qtSub - 250) * 0.18).toFixed(2));
  await livePrisma.salesOrder.create({
    data: {
      orderNo: `${cfg.tag}-QT-0002`,
      orderDate: d(addDays(cfg.dateAnchor.baseDate, 5)),
      customerId: cust2.customer.id,
      mobile: cfg.customers[1].phone,
      status: SalesOrderStatus.QUOTED,
      subtotal: qtSub,
      totalDiscount: 250,
      orderDiscountType: "FLAT",
      orderDiscountValue: 250,
      totalTax: qtTax,
      totalCgst: Number((qtTax / 2).toFixed(2)),
      totalSgst: Number((qtTax / 2).toFixed(2)),
      netAmount: qtSub - 250 + qtTax,
      orderType: "QUOTATION",
      orderSource: "TELECALLER",
      salesPersonName: employees[1].fullName,
      narration: "Active quotation sent via Telecaller",
      createdBy: staffUser1.userId,
      sourceEmployeeId: employees[1].id,
      items: {
        create: [
          {
            productId: products[1].id,
            quantity: cfg.financialAmounts.invoice2Qty[0],
            unitPrice: cfg.products[1].rate,
            taxableAmount: qtSub - 250,
            cgstRate: 9,
            cgstAmount: Number((qtTax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((qtTax / 2).toFixed(2)),
            lineTotal: qtSub - 250 + qtTax,
          },
        ],
      },
    },
  });

  const inv1Paid = Math.round(so1Grand * 0.7);
  const sinv1 = await livePrisma.salesInvoice.create({
    data: {
      invoiceNo: `${cfg.company.invoicePrefix}-26-0001`,
      invoiceDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
      dueDate: d(addDays(cfg.dateAnchor.baseDate, 34)),
      status: "CONFIRMED",
      customerId: cust1.customer.id,
      salesOrderId: so1.id,
      storeId: fgStore.storeId,
      companyId: company.id,
      subTotal: so1Sub,
      totalDiscount: 0,
      taxTotal: so1Tax,
      grandTotal: so1Grand,
      openingBalance: cust1.customer.openingBalance,
      closingBalance: Number(cust1.customer.openingBalance) + so1Grand - inv1Paid,
      dcNo: `${cfg.tag}-DC-001`,
      numberOfBundle: 12,
      payments: [{ method: "BANK", amount: inv1Paid, date: addDays(cfg.dateAnchor.baseDate, 4) }],
      createdBy: createdById,
      items: {
        create: [
          {
            productId: products[0].id,
            description: products[0].productName,
            uom: "PCS",
            quantity: so1Qty,
            unitPrice: so1Price,
            tax: 18,
            taxableAmount: so1Sub,
            cgstRate: 9,
            cgstAmount: Number((so1Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((so1Tax / 2).toFixed(2)),
            lineTotal: so1Grand,
          },
        ],
      },
      paymentRecords: {
        create: [
          {
            amount: inv1Paid,
            paymentMethod: "BANK",
            referenceNumber: `UTR-${cfg.tag}-7781`,
            paymentDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
            recordedBy: createdById,
            voucherPosted: true,
          },
        ],
      },
    },
    include: { items: true },
  });

  const inv2Qty = cfg.financialAmounts.invoice2Qty[1] ?? cfg.financialAmounts.invoice2Qty[0];
  const inv2Price = cfg.products[1].rate;
  const inv2Sub = inv2Qty * inv2Price;
  const inv2Tax = Number((inv2Sub * 0.18).toFixed(2));
  const inv2Grand = inv2Sub + inv2Tax;
  const sinv2 = await livePrisma.salesInvoice.create({
    data: {
      invoiceNo: `${cfg.company.invoicePrefix}-26-0002`,
      invoiceDate: d(addDays(cfg.dateAnchor.baseDate, 5)),
      dueDate: d(addDays(cfg.dateAnchor.baseDate, 20)),
      status: "PAID",
      customerId: cust2.customer.id,
      storeId: fgStore.storeId,
      companyId: company.id,
      subTotal: inv2Sub,
      totalDiscount: 0,
      taxTotal: inv2Tax,
      grandTotal: inv2Grand,
      openingBalance: cust2.customer.openingBalance,
      closingBalance: cust2.customer.openingBalance,
      dcNo: `${cfg.tag}-DC-002`,
      numberOfBundle: 8,
      payments: [{ method: "CASH", amount: inv2Grand, date: addDays(cfg.dateAnchor.baseDate, 5) }],
      createdBy: createdById,
      items: {
        create: [
          {
            productId: products[1].id,
            description: products[1].productName,
            uom: "PCS",
            quantity: inv2Qty,
            unitPrice: inv2Price,
            tax: 18,
            taxableAmount: inv2Sub,
            cgstRate: 9,
            cgstAmount: Number((inv2Tax / 2).toFixed(2)),
            sgstRate: 9,
            sgstAmount: Number((inv2Tax / 2).toFixed(2)),
            lineTotal: inv2Grand,
          },
        ],
      },
      paymentRecords: {
        create: [
          {
            amount: inv2Grand,
            paymentMethod: "CASH",
            referenceNumber: `CSH-${cfg.tag}-02`,
            paymentDate: d(addDays(cfg.dateAnchor.baseDate, 5)),
            recordedBy: createdById,
            voucherPosted: true,
          },
        ],
      },
    },
  });

  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-SLS-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 4)),
      type: VoucherType.SALES,
      narration: `Sales Invoice ${sinv1.invoiceNo}`,
      refDocType: "SALES_INVOICE",
      refDocId: sinv1.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: cust1.ledger.id, debitAmount: so1Grand, narration: `Receivable from ${cust1.customer.firmName}` },
          { creditLedgerId: salesLedger.id, creditAmount: so1Sub, narration: "Sales revenue" },
          { creditLedgerId: cgstLiaLedger.id, creditAmount: Number((so1Tax / 2).toFixed(2)), narration: "Output CGST" },
          { creditLedgerId: sgstLiaLedger.id, creditAmount: Number((so1Tax / 2).toFixed(2)), narration: "Output SGST" },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-RCP-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 4)),
      type: VoucherType.RECEIPT,
      narration: `Bank receipt for ${sinv1.invoiceNo}`,
      refDocType: "SALES_INVOICE_RCP",
      refDocId: sinv1.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: bankLedger.id, debitAmount: inv1Paid, narration: "UTR bank deposit" },
          { creditLedgerId: cust1.ledger.id, creditAmount: inv1Paid, narration: "Customer receipt credit" },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-SLS-0002`,
      date: d(addDays(cfg.dateAnchor.baseDate, 5)),
      type: VoucherType.SALES,
      narration: `Sales Invoice ${sinv2.invoiceNo} (Cash)`,
      refDocType: "SALES_INVOICE",
      refDocId: sinv2.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: cust2.ledger.id, debitAmount: inv2Grand, narration: `Receivable from ${cust2.customer.firmName}` },
          { creditLedgerId: salesLedger.id, creditAmount: inv2Sub, narration: "Sales revenue" },
          { creditLedgerId: cgstLiaLedger.id, creditAmount: Number((inv2Tax / 2).toFixed(2)), narration: "Output CGST" },
          { creditLedgerId: sgstLiaLedger.id, creditAmount: Number((inv2Tax / 2).toFixed(2)), narration: "Output SGST" },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-RCP-0002`,
      date: d(addDays(cfg.dateAnchor.baseDate, 5)),
      type: VoucherType.RECEIPT,
      narration: `Cash receipt for ${sinv2.invoiceNo}`,
      refDocType: "SALES_INVOICE_RCP",
      refDocId: sinv2.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: cashLedger.id, debitAmount: inv2Grand, narration: "Cash counter collection" },
          { creditLedgerId: cust2.ledger.id, creditAmount: inv2Grand, narration: "Customer receipt credit" },
        ],
      },
    },
  });

  const srtQty = 5;
  const srtSub = srtQty * so1Price;
  const srtTax = Number((srtSub * 0.18).toFixed(2));
  const srtGrand = srtSub + srtTax;
  const srt = await livePrisma.salesReturn.create({
    data: {
      returnNo: `${cfg.tag}-SR-0001`,
      returnDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
      customerId: cust1.customer.id,
      salesInvoiceId: sinv1.id,
      storeId: fgStore.storeId,
      reason: "Minor transit dent on 5 pieces",
      orgInvNo: sinv1.invoiceNo,
      orgInvDate: sinv1.invoiceDate,
      refundMode: "CREDIT_NOTE",
      subTotal: srtSub,
      taxAmount: srtTax,
      grandTotal: srtGrand,
      status: "APPROVED",
      narration: `Credit note issued against ${sinv1.invoiceNo}`,
      companyId: company.id,
      createdBy: createdById,
      items: {
        create: [
          {
            productId: products[0].id,
            salesInvoiceItemId: sinv1.items[0].id,
            quantity: srtQty,
            uom: "PCS",
            unitPrice: so1Price,
            taxRate: 18,
            lineTotal: srtGrand,
            reason: "Returned to FG Store",
          },
        ],
      },
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-SRT-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 6)),
      type: VoucherType.SALES_RETURN,
      narration: `Sales Return ${srt.returnNo}`,
      refDocType: "SALES_RETURN",
      refDocId: srt.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: salesRetLedger.id, debitAmount: srtGrand, narration: "Sales return debit" },
          { creditLedgerId: cust1.ledger.id, creditAmount: srtGrand, narration: "Customer credit note adjustment" },
        ],
      },
    },
  });

  // Update Cust1 outstandingAmount consistently
  await livePrisma.customer.update({
    where: { id: cust1.customer.id },
    data: { outstandingAmount: { increment: so1Grand - inv1Paid - srtGrand } },
  });

  // 9. Expenses, Petty Cash, Contra & Journal Vouchers
  const exp1 = await livePrisma.expense.create({
    data: {
      expenseNumber: `${cfg.tag}-EXP-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 2)),
      expenseCategory: "Rent & Facility",
      expense: `Factory Shed Monthly Rent (${cfg.label})`,
      amount: cfg.financialAmounts.expense1Amount,
      description: `Monthly Factory Shed Rent (${cfg.label})`,
      paymentMethod: "BANK",
      status: "Approved",
      debitLedgerId: rentLedger.id,
      creditLedgerId: bankLedger.id,
      companyId: company.id,
      createdBy: staffUser1.userId,
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-VEXP-001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 2)),
      type: VoucherType.EXPENSE,
      narration: `Factory Rent Expense (${exp1.expenseNumber})`,
      refDocType: "EXPENSE",
      refDocId: exp1.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: rentLedger.id, debitAmount: cfg.financialAmounts.expense1Amount, narration: "Rent debit" },
          { creditLedgerId: bankLedger.id, creditAmount: cfg.financialAmounts.expense1Amount, narration: "Bank payment" },
        ],
      },
    },
  });

  const exp2 = await livePrisma.expense.create({
    data: {
      expenseNumber: `${cfg.tag}-EXP-0002`,
      date: d(addDays(cfg.dateAnchor.baseDate, 6)),
      expenseCategory: "Utilities & Power",
      expense: `EB Industrial Power Bill (${cfg.label})`,
      amount: cfg.financialAmounts.expense2Amount,
      description: `TANGEDCO EB Industrial Tariff (${cfg.label})`,
      paymentMethod: "BANK",
      status: "Approved",
      debitLedgerId: elecLedger.id,
      creditLedgerId: bankLedger.id,
      companyId: company.id,
      createdBy: staffUser1.userId,
    },
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-VEXP-002`,
      date: d(addDays(cfg.dateAnchor.baseDate, 6)),
      type: VoucherType.EXPENSE,
      narration: `Electricity Expense (${exp2.expenseNumber})`,
      refDocType: "EXPENSE",
      refDocId: exp2.id,
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: elecLedger.id, debitAmount: cfg.financialAmounts.expense2Amount, narration: "EB power debit" },
          { creditLedgerId: bankLedger.id, creditAmount: cfg.financialAmounts.expense2Amount, narration: "Bank payment" },
        ],
      },
    },
  });

  await livePrisma.pettyCashEntry.createMany({
    data: [
      {
        entryNo: `${cfg.tag}-PC-0001`,
        entryDate: d(addDays(cfg.dateAnchor.baseDate, 1)),
        category: "Cash Replenishment",
        description: "Withdrawn from Cash Drawer for Petty Cash",
        amount: cfg.financialAmounts.pettyInAmount,
        type: "IN",
        paidTo: "Admin Cashier",
        accountLedgerId: cashLedger.id,
        companyId: company.id,
        createdBy: createdById,
      },
      {
        entryNo: `${cfg.tag}-PC-0002`,
        entryDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
        category: "Tea & Factory Refreshments",
        description: "Shift tea, snacks & courier stamps",
        amount: cfg.financialAmounts.pettyOutAmount,
        type: "OUT",
        paidTo: "Balaji Tea Stall",
        accountLedgerId: rentLedger.id,
        companyId: company.id,
        createdBy: createdById,
      },
    ],
  });
  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-V-PC-01`,
      date: d(addDays(cfg.dateAnchor.baseDate, 1)),
      type: VoucherType.CONTRA,
      narration: "Petty cash replenishment",
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: pettyCashLedger.id, debitAmount: cfg.financialAmounts.pettyInAmount, narration: "Petty cash in" },
          { creditLedgerId: cashLedger.id, creditAmount: cfg.financialAmounts.pettyInAmount, narration: "Cash counter out" },
        ],
      },
    },
  });

  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-CTR-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 7)),
      type: VoucherType.CONTRA,
      narration: "Cash deposited into HDFC Current Account",
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: bankLedger.id, debitAmount: 15000, narration: "Bank deposit" },
          { creditLedgerId: cashLedger.id, creditAmount: 15000, narration: "Cash withdrawn from counter" },
        ],
      },
    },
  });

  await livePrisma.voucher.create({
    data: {
      voucherNo: `${cfg.tag}-JRN-0001`,
      date: d(addDays(cfg.dateAnchor.baseDate, 7)),
      type: VoucherType.JOURNAL,
      narration: "Opening reserve allocation journal entry",
      createdBy: createdById,
      items: {
        create: [
          { debitLedgerId: cashLedger.id, debitAmount: 5000, narration: "Reserve cash adjustment" },
          { creditLedgerId: retainedLedger.id, creditAmount: 5000, narration: "Retained earnings reserve" },
        ],
      },
    },
  });

  // 10. Sales Reps & Telecaller Modules
  const repEmp = employees[0];
  const rep2Emp = employees[3 % employees.length];
  const rep1 = await livePrisma.salesRep.create({
    data: {
      companyId: company.id,
      repCode: `${cfg.tag}-REP-01`,
      employeeId: repEmp.id,
      assignedAreas: ["Chennai North", "Ambattur"],
      region: "Chennai Metro",
      status: "Active",
      remarks: "Key industrial accounts",
    },
  });
  const rep2 = await livePrisma.salesRep.create({
    data: {
      companyId: company.id,
      repCode: `${cfg.tag}-REP-02`,
      employeeId: rep2Emp.id,
      assignedAreas: ["Coimbatore", "Tiruppur"],
      region: "Western TN",
      status: "Active",
      remarks: "Distributor network",
    },
  });
  await livePrisma.salesRepCustomer.createMany({
    data: [
      { salesRepId: rep1.id, customerId: cust1.customer.id, companyId: company.id },
      { salesRepId: rep2.id, customerId: cust2.customer.id, companyId: company.id },
    ],
  });
  await livePrisma.salesRepDailyEntry.createMany({
    data: [
      {
        companyId: company.id,
        salesRepId: rep1.id,
        customerId: cust1.customer.id,
        entryDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
        collectedAmount: 12500,
        paymentMode: "CASH",
        referenceNo: `CSH-FLD-${cfg.tag}-01`,
        status: "COMPLETED",
        remarks: `Field cash collected by ${repEmp.fullName}`,
      },
      {
        companyId: company.id,
        salesRepId: rep1.id,
        customerId: cust2.customer.id,
        entryDate: d(addDays(cfg.dateAnchor.baseDate, 5)),
        collectedAmount: 18500,
        paymentMode: "CHEQUE",
        referenceNo: `CHQ-${cfg.tag}-4421`,
        status: "DEPOSITED",
        remarks: "ICICI Cheque handed over to accounts",
      },
      {
        companyId: company.id,
        salesRepId: rep2.id,
        customerId: cust1.customer.id,
        entryDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
        collectedAmount: 0,
        paymentMode: "FOLLOW_UP",
        promisedDate: d(addDays(cfg.dateAnchor.baseDate, 10)),
        status: "PENDING",
        remarks: `Balance follow-up scheduled for ${cust1.customer.firmName}`,
      },
    ],
  });

  const tcEmp1 = employees[1];
  const tcEmp2 = employees[Math.min(4, employees.length - 1)];
  const tc1 = await livePrisma.telecaller.create({
    data: {
      companyId: company.id,
      telecallerCode: `${cfg.tag}-TC-01`,
      employeeId: tcEmp1.id,
      status: "Active",
      remarks: "Outbound customer retention desk",
      createdBy: createdById,
    },
  });
  const tc2 = await livePrisma.telecaller.create({
    data: {
      companyId: company.id,
      telecallerCode: `${cfg.tag}-TC-02`,
      employeeId: tcEmp2.id,
      status: "Active",
      remarks: "New lead qualification desk",
      createdBy: createdById,
    },
  });
  await livePrisma.telecallerCustomer.createMany({
    data: [
      { telecallerId: tc1.id, customerId: cust1.customer.id, companyId: company.id },
      { telecallerId: tc1.id, customerId: cust2.customer.id, companyId: company.id },
      { telecallerId: tc2.id, customerId: customers[customers.length - 1].customer.id, companyId: company.id },
    ],
  });
  const call1 = await livePrisma.telecallerCallLog.create({
    data: {
      companyId: company.id,
      telecallerId: tc1.id,
      customerId: cust1.customer.id,
      calledAt: d(addDays(cfg.dateAnchor.baseDate, 3)),
      callStatus: TelecallerCallStatus.ANSWERED,
      callPurpose: "Monthly Repeat Order Confirmation",
      callOutcome: "ORDER_EXPECTED",
      callNotes: "Confirmed repeat requirement for next week",
      durationSeconds: 215,
      createdBy: createdById,
    },
  });
  await livePrisma.telecallerCallLog.create({
    data: {
      companyId: company.id,
      telecallerId: tc1.id,
      customerId: cust2.customer.id,
      calledAt: d(addDays(cfg.dateAnchor.baseDate, 4)),
      callStatus: TelecallerCallStatus.NOT_ANSWERED,
      callPurpose: "Payment & Quotation Follow-up",
      callNotes: "Buyer in transit, callback requested afternoon",
      durationSeconds: 45,
      createdBy: createdById,
    },
  });
  await livePrisma.telecallerFollowUp.createMany({
    data: [
      {
        companyId: company.id,
        telecallerId: tc1.id,
        customerId: cust1.customer.id,
        callLogId: call1.id,
        scheduledAt: d(addDays(cfg.dateAnchor.baseDate, 9)),
        status: FollowUpStatus.PENDING,
        notes: "Confirm monthly PO schedule",
        createdBy: createdById,
      },
      {
        companyId: company.id,
        telecallerId: tc2.id,
        customerId: cust2.customer.id,
        scheduledAt: d(addDays(cfg.dateAnchor.baseDate, 5)),
        status: FollowUpStatus.COMPLETED,
        completedAt: d(addDays(cfg.dateAnchor.baseDate, 5)),
        notes: "Sent updated quotation PDF",
        createdBy: createdById,
      },
    ],
  });

  // 11. Production Module
  const prodOrder1 = await livePrisma.productionOrder.create({
    data: {
      productionOrderId: `${cfg.tag}-PRO-0001`,
      orderDate: d(addDays(cfg.dateAnchor.baseDate, 1)),
      dueDate: d(addDays(cfg.dateAnchor.baseDate, 5)),
      productItemId: products[0].id,
      targetQty: 500,
      producedQty: 480,
      rejectedQty: 12,
      scrapQty: 8,
      uom: "PCS",
      status: "COMPLETED",
      batchNo: `BTH-${cfg.tag}-001`,
      machineMachineId: machines[0].machineId,
      priority: "HIGH",
      sourceStoreId: rmStore.storeId,
      requiredRawMaterialQty: 250,
      weightPerPieceUsed: cfg.products[0].weightPerPiece,
      weekStartDate: d(cfg.dateAnchor.baseDate),
      weekEndDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
      remarks: "Batch completed & shifted to FG Store",
      createdBy: createdById,
    },
  });
  const prodOrder2 = await livePrisma.productionOrder.create({
    data: {
      productionOrderId: `${cfg.tag}-PRO-0002`,
      orderDate: d(addDays(cfg.dateAnchor.baseDate, 4)),
      dueDate: d(addDays(cfg.dateAnchor.baseDate, 10)),
      productItemId: products[1].id,
      targetQty: 300,
      producedQty: 140,
      rejectedQty: 4,
      scrapQty: 2,
      uom: "PCS",
      status: "IN_PROGRESS",
      batchNo: `BTH-${cfg.tag}-002`,
      machineMachineId: machines[1 % machines.length].machineId,
      priority: "MEDIUM",
      sourceStoreId: rmStore.storeId,
      requiredRawMaterialQty: 180,
      weightPerPieceUsed: cfg.products[1].weightPerPiece,
      weekStartDate: d(cfg.dateAnchor.baseDate),
      weekEndDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
      remarks: "Currently running on floor",
      createdBy: createdById,
    },
  });

  await livePrisma.productionOrderHistory.create({
    data: {
      productionOrderId: prodOrder1.productionOrderId,
      fromStatus: "IN_PROGRESS",
      toStatus: "COMPLETED",
      action: "COMPLETED",
      remarks: "Order marked COMPLETED after QC clearance",
      changedBy: createdById,
    },
  });

  const wk1Id = `${cfg.tag}-WK-001`;
  const wk2Id = `${cfg.tag}-WK-002`;
  await livePrisma.weeklyMachineProgram.createMany({
    data: [
      {
        weeklyProgramId: wk1Id,
        machineId: machines[0].machineId,
        productionOrderId: prodOrder1.productionOrderId,
        productId: products[0].id,
        weekStartDate: d(cfg.dateAnchor.baseDate),
        weekEndDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
        dayOfWeek: 1,
        shiftId: shiftDay.shiftCode,
        plannedQty: 500,
        status: "COMPLETED",
        createdBy: createdById,
      },
      {
        weeklyProgramId: wk2Id,
        machineId: machines[1 % machines.length].machineId,
        productionOrderId: prodOrder2.productionOrderId,
        productId: products[1].id,
        weekStartDate: d(cfg.dateAnchor.baseDate),
        weekEndDate: d(addDays(cfg.dateAnchor.baseDate, 6)),
        dayOfWeek: 2,
        shiftId: shiftNight.shiftCode,
        plannedQty: 300,
        status: "IN_PROGRESS",
        createdBy: createdById,
      },
    ],
  });

  const dailyPlan1 = await livePrisma.dailyProductionPlan.create({
    data: {
      dailyPlanId: `${cfg.tag}-DP-0001`,
      weeklyProgramId: wk1Id,
      productionDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      machineId: machines[0].machineId,
      productionOrderId: prodOrder1.productionOrderId,
      shiftId: shiftDay.shiftCode,
      plannedQty: 250,
      plannedHours: 8,
      status: "COMPLETED",
      remarks: "Smooth shift execution",
      createdBy: createdById,
      dailyPlanOperators: {
        create: [{ employeeId: employees[Math.min(2, employees.length - 1)].id }],
      },
    },
  });

  await livePrisma.hourlyProduction.create({
    data: {
      productionOrderId: prodOrder1.productionOrderId,
      machineId: machines[0].machineId,
      dailyPlanId: dailyPlan1.dailyPlanId,
      productionDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      shiftId: shiftDay.shiftCode,
      totalQtyProduced: 245,
      totalRejectQty: 5,
      totalScrapQty: 2,
      totalDowntime: 12,
      hourlyEntries: [
        { hour: "08:00-09:00", target: 35, produced: 34, reject: 1, downtime: 4 },
        { hour: "09:00-10:00", target: 35, produced: 35, reject: 0, downtime: 0 },
      ],
      status: "COMPLETED",
      remarks: "Shift log completed",
    },
  });

  await livePrisma.productionWastage.create({
    data: {
      wastageNo: `${cfg.tag}-WST-0001`,
      wastageDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      productionOrderId: prodOrder1.productionOrderId,
      productId: products[0].id,
      machineId: machines[0].machineId,
      shiftId: shiftDay.shiftCode,
      storeId: wasteStore.storeId,
      categoryId: catWaste.id,
      wastageType: WastageType.STARTUP,
      quantity: 12.5,
      uom: "KG",
      estimatedValue: 1100,
      status: WastageStatus.APPROVED,
      remarks: "Purge lump & flash trimmings stored for regrind",
      createdBy: createdById,
    },
  });

  await livePrisma.goodsDispatch.create({
    data: {
      dispatchNumber: `${cfg.tag}-GD-0001`,
      dispatchDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
      destinationStoreId: fgStore.storeId,
      vehicleNumber: `TN-09-${cfg.tag}-4411`,
      driverName: "Murugan K",
      dcNumber: `${cfg.tag}-DC-001`,
      status: "RECEIVED",
      remarks: "Transferred from Production Floor to FG Store",
      createdBy: createdById,
      items: {
        create: [
          {
            productionOrderId: prodOrder1.productionOrderId,
            productItemId: products[0].id,
            dispatchQty: so1Qty,
            receivedQty: so1Qty,
            uom: "PCS",
          },
        ],
      },
    },
  });

  await livePrisma.productShiftRecord.create({
    data: {
      productId: products[0].id,
      productionOrderId: prodOrder1.productionOrderId,
      machineId: machines[0].machineId,
      shiftId: shiftDay.shiftCode,
      achievedQty: 245,
      targetQty: 250,
      recordedDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      isHighest: true,
      operators: {
        create: [{ employeeId: employees[Math.min(2, employees.length - 1)].id }],
      },
    },
  });

  await livePrisma.productCapacityHistory.create({
    data: {
      productId: products[0].id,
      previousCapacity: 220,
      newCapacity: 245,
      productionDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      machineId: machines[0].machineId,
      shiftId: shiftDay.shiftCode,
      productionOrderId: prodOrder1.productionOrderId,
      targetQty: 250,
      actualQty: 245,
      achievementPct: 98.0,
      updatedBy: createdById,
    },
  });

  await livePrisma.machineOeeSnapshot.create({
    data: {
      machineId: machines[0].machineId,
      dailyPlanId: dailyPlan1.dailyPlanId,
      productionDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
      shiftId: shiftDay.shiftCode,
      plannedRunTime: 480,
      actualRunTime: 455,
      totalDowntime: 25,
      totalProduced: 245,
      goodQty: 240,
      rejectQty: 5,
      availability: 94.79,
      performance: 92.5,
      quality: 97.96,
      oeePercent: 85.89,
    },
  });

  await livePrisma.eodStockSnapshot.createMany({
    data: [
      {
        category: EodItemCategory.RAW_MATERIAL,
        itemId: rawMaterials[0].rawMaterialId,
        itemCode: rawMaterials[0].rawMaterialId,
        itemName: rawMaterials[0].materialName,
        uom: "KG",
        storeId: rmStore.storeId,
        snapshotDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
        startQty: cfg.rawMaterials[0].openingStock,
        eodQty: cfg.rawMaterials[0].openingStock + po1Qty + 25,
        recordedAt: d(addDays(cfg.dateAnchor.baseDate, 3)),
      },
      {
        category: EodItemCategory.FINISHED_PRODUCT,
        itemId: String(products[0].id),
        itemCode: products[0].productCode,
        itemName: products[0].productName,
        uom: "PCS",
        storeId: fgStore.storeId,
        snapshotDate: d(addDays(cfg.dateAnchor.baseDate, 3)),
        startQty: cfg.products[0].openingStock,
        eodQty: cfg.products[0].openingStock + 5,
        recordedAt: d(addDays(cfg.dateAnchor.baseDate, 3)),
      },
    ],
  });

  // 12. Payroll Module
  await livePrisma.payrollConfig.create({
    data: {
      companyId: company.id,
      dailySalaryFormula: "MONTHLY_BY_CALENDAR",
      salaryCalculationMethod: "CALENDAR_DAYS",
      fixedDays: 26,
      defaultWorkingHoursPerDay: 8,
      otEnabled: true,
      otMethod: "SLAB",
      pfEnabled: true,
      esiEnabled: true,
      professionalTaxEnabled: true,
      professionalTaxAmount: 200,
    },
  });

  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    const monthly = cfg.employees[i].monthlySalary;
    await livePrisma.employeePayrollConfig.create({
      data: {
        employeeId: emp.id,
        salaryType: cfg.employees[i].salaryType === SalaryType.daily ? "DAILY" : "MONTHLY",
        monthlySalary: monthly,
        basicSalary: Math.round(monthly * 0.6),
        da: Math.round(monthly * 0.15),
        hra: Math.round(monthly * 0.15),
        otherAllowance: Math.round(monthly * 0.1),
        dailySalary: cfg.employees[i].salaryType === SalaryType.daily ? Math.round(monthly / 26) : null,
        bankAccount: emp.accountNumber,
        ifscCode: emp.ifscCode,
        bankName: emp.bankName,
        pfNumber: emp.pfNumber,
        esiNumber: emp.esiNumber,
        paymentMode: "BANK",
      },
    });

    for (let dayOffset = 0; dayOffset < 5; dayOffset++) {
      const attDate = addDays(cfg.dateAnchor.baseDate, dayOffset);
      await livePrisma.attendanceRecord.create({
        data: {
          employeeId: emp.id,
          date: attDate,
          period: cfg.dateAnchor.monthPeriod,
          status: dayOffset === 4 && i === employees.length - 1 ? "HALF_DAY" : "PRESENT",
          shiftId: i % 2 === 0 ? shiftDay.id : shiftNight.id,
          inTime: i % 2 === 0 ? "08:00" : "20:00",
          outTime: i % 2 === 0 ? "17:30" : "04:30",
          otHours: i >= 2 ? 1.5 : 0,
          otAmount: i >= 2 ? 180 : 0,
          lateMinutes: 0,
        },
      });
    }
  }

  await livePrisma.employeePermanentDeduction.create({
    data: {
      employeeId: employees[0].id,
      type: "WELFARE",
      label: "Staff Canteen & Welfare Fund",
      amount: 350,
      isActive: true,
    },
  });
  await livePrisma.salaryAdvance.createMany({
    data: [
      {
        employeeId: employees[0].id,
        amount: cfg.financialAmounts.advance1Amount,
        disbursedDate: d(addDays(cfg.dateAnchor.baseDate, 1)),
        reason: "Festival family advance (partially recovered)",
        recoveredAmount: cfg.financialAmounts.advance1Recovered,
        status: "PENDING",
      },
      {
        employeeId: employees[1].id,
        amount: cfg.financialAmounts.advance2Amount,
        disbursedDate: d(addDays(cfg.dateAnchor.baseDate, 2)),
        reason: "Medical reimbursement advance (settled)",
        recoveredAmount: cfg.financialAmounts.advance2Amount,
        status: "RECOVERED",
      },
    ],
  });

  let runGross = 0;
  let runNet = 0;
  let runPfEmp = 0;
  let runPfEr = 0;
  const resultInputs = cfg.employees.map((e, idx) => {
    const emp = employees[idx];
    const basic = Math.round(e.monthlySalary * 0.6);
    const pfEmp = Math.round(Math.min(basic, 15000) * 0.12);
    const pfEr = pfEmp;
    const pt = 200;
    const ded = pfEmp + pt + (idx === 0 ? 350 + cfg.financialAmounts.advance1Recovered : 0);
    const net = e.monthlySalary - ded;
    runGross += e.monthlySalary;
    runNet += net;
    runPfEmp += pfEmp;
    runPfEr += pfEr;
    return {
      employeeId: emp.id,
      employeeCode: emp.empCode,
      employeeName: emp.fullName!,
      department: departments[e.deptIdx % departments.length].name,
      salaryType: e.salaryType === SalaryType.daily ? "DAILY" : "MONTHLY",
      totalDays: 30,
      presentDays: 29,
      absentDays: 1,
      dailyRate: Number((e.monthlySalary / 30).toFixed(2)),
      earnedSalary: e.monthlySalary,
      grossSalary: e.monthlySalary,
      otHours: idx >= 2 ? 7.5 : 0,
      otPay: idx >= 2 ? 900 : 0,
      pfWage: Math.min(basic, 15000),
      employeePf: pfEmp,
      employerPf: pfEr,
      pfApplicable: true,
      esiApplicable: e.monthlySalary <= 21000,
      professionalTax: pt,
      salaryAdvance: idx === 0 ? cfg.financialAmounts.advance1Recovered : 0,
      otherDeductions: idx === 0 ? 350 : 0,
      totalDeductions: ded,
      bankTransfer: net,
      actualSalary: net,
      netSalary: net,
      paymentMode: "BANK",
    };
  });

  await livePrisma.payrollRun.create({
    data: {
      runCode: `PR-${cfg.tag}-${cfg.dateAnchor.monthPeriod}`,
      period: cfg.dateAnchor.monthPeriod,
      type: "MONTHLY",
      status: "APPROVED",
      employeeCategory: "ALL",
      calendarDays: 30,
      totalEmployees: employees.length,
      totalGross: runGross,
      totalNetSalary: runNet,
      totalPfEmployee: runPfEmp,
      totalPfEmployer: runPfEr,
      createdById,
      approvedById: createdById,
      approvedAt: d(addDays(cfg.dateAnchor.baseDate, 7)),
      results: { create: resultInputs },
    },
  });

  console.log(`\n✅ ${cfg.label} (${cfg.tag}) Seeded Successfully!`);
  console.log("   - Login: admin@sunsea.in / " + (process.env.ADMIN_PASSWORD || "Admin@123"));
  console.log(`   - Company: ${company.companyName} (${company.companyCode}) | FY: ${cfg.dateAnchor.fyName}`);
  console.log(`   - Masters: ${customers.length} Customers, ${suppliers.length} Suppliers, ${employees.length} Employees, ${machines.length} Machines`);
  console.log(`   - Inventory: ${rawMaterials.length} Raw Materials, ${products.length} Production Products, ${salesProducts.length} Sales Products`);
  console.log("   - Transactions: 2 Sales Orders, 2 Sales Invoices, 1 Sales Return, 2 POs, 1 GRN, 1 Purchase Return, 2 Expenses, 2 Petty Cash, Vouchers");
  console.log(`   - Operations: 2 Sales Reps + 3 Daily Entries, 2 Telecallers + Calls & Follow-ups, 2 Production Orders + Plans + OEE + EOD, Payroll Run (${employees.length} slips)\n`);
}
