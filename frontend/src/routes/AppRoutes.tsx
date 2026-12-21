import { Suspense, lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";

import BaseLayout from "../components/layout/BaseLayout";
import PageContainer from "../components/layout/PageContainer";
import ProtectedRoute from "./ProtectedRoute";
import PublicRoute from "./PublicRoute";
import CommonLoader from "../components/ui/Loader/CommonLoader";

// ===========================================================================
// CORE
// ===========================================================================
const Dashboard = lazy(() => import("../modules/dashboard/pages/DashboardPage"));
const ProductionDashboard = lazy(() => import("../modules/dashboard/pages/ProductionDashboard"));
const OeeDashboard = lazy(() => import("../modules/dashboard/pages/OeeDashboard"));
const TvDashboard = lazy(() => import("../modules/dashboard/tv/TvDashboard"));
const NotFoundPage = lazy(() => import("../modules/not-found/pages/NotFoundPage"));
const UnauthorizedPage = lazy(() => import("../modules/unauthorized/pages/UnauthorizedPage"));
const LoginPage = lazy(() => import("../modules/login/pages/LoginPage"));
const ResetPassword = lazy(() => import("../modules/passwordreset/pages/ResetPassword"));
const ForcePasswordReset = lazy(() => import("../modules/passwordreset/pages/ForcePasswordReset"));

// ===========================================================================
// ADMINISTRATION & ORGANIZATION
// ===========================================================================
const ProfilePage = lazy(() => import("../modules/profile/ProfilePage"));
const CompanySettings = lazy(() => import("../modules/company/pages/CompanySettings"));
const RoleList = lazy(() => import("../modules/roles/pages/RoleList"));
const RolePermissionMapping = lazy(() => import("../modules/role-permissions/pages/RolePermissionMapping"));
const DepartmentList = lazy(() => import("../modules/departments/pages/DepartmentList"));
const WhatsappSettings = lazy(() => import("../modules/whatsapp/WhatsappCreate"));
const EmailConfigPage = lazy(() => import("../modules/email-config/pages/EmailConfigPage"));
const InvoiceSettings = lazy(() => import("../modules/sales-order-invoice/sales-invoiceCreate"));
const UserList = lazy(() => import("../modules/users/pages/UserList"));
const PermissionList = lazy(() => import("../modules/permissions/pages/PermissionList"));
const Settings = lazy(() => import("../modules/settings/Setting"));
const AuditLogPage = lazy(() => import("../modules/audit/pages/AuditLogPage"));

// ===========================================================================
// CATEGORY MASTER
// ===========================================================================
const CategoryList = lazy(() => import("../modules/category/pages/CategoryList"));
const CategoryForm = lazy(() => import("../modules/category/pages/CategoryForm"));

// ===========================================================================
// PRODUCT MASTER
// ===========================================================================
const ProductList = lazy(() => import("../modules/product/pages/ProductList"));
const UomList = lazy(() => import("../modules/product/pages/UOMList"));
const RawMaterialList = lazy(() => import("../modules/raw-materials/pages/RawMaterialList"));
const WastageStoreList = lazy(() => import("../modules/wastage-store/pages/WastageStoreList"));
const SalesProductList = lazy(() => import("../modules/sales-product/pages/SalesProductList"));

// const ProductForm = lazy(() => import("../modules/product/pages/ProductForm"));
const RawMaterialForm = lazy(() => import("../modules/raw-materials/pages/RawMaterialForm"));
const SalesProductForm = lazy(() => import("../modules/sales-product/pages/SalesProductForm"));
const WastageStoreForm = lazy(() => import("../modules/wastage-store/pages/WastageStoreForm"));

// ===========================================================================
// HR & ORGANIZATION
// ===========================================================================
const EmployeeList = lazy(() => import("../modules/employee/pages/EmployeeList"));
const EmployeeForm = lazy(() => import("../modules/employee/pages/EmployeeForm"));
const EmployeeViewPage = lazy(() => import("../modules/employee/pages/EmployeeViewPage"));

const SalesRepListPage = lazy(() => import("../modules/sales-rep/pages/SalesRepListPage"));
const SalesRepFormPage = lazy(() => import("../modules/sales-rep/pages/SalesRepFormPage"));
const SalesRepDailyLogPage = lazy(() => import("../modules/sales-rep/pages/SalesRepDailyLogPage"));
const SalesRepRemindersPage = lazy(() => import("../modules/sales-rep/pages/SalesRepRemindersPage"));
const SalesRepChequeTransfersPage = lazy(() => import("../modules/sales-rep/pages/SalesRepChequeTransfersPage"));

const TelecallerDashboardPage = lazy(() => import("../modules/telecaller/pages/TelecallerDashboardPage"));
const TelecallerListPage = lazy(() => import("../modules/telecaller/pages/TelecallerListPage"));
const TelecallerFormPage = lazy(() => import("../modules/telecaller/pages/TelecallerFormPage"));
const TelecallerWorkspacePage = lazy(() => import("../modules/telecaller/pages/TelecallerWorkspacePage"));
const TelecallerCallCreatePage = lazy(() => import("../modules/telecaller/pages/TelecallerCallCreatePage"));
const TelecallerCallHistoryPage = lazy(() => import("../modules/telecaller/pages/TelecallerCallHistoryPage"));
const TelecallerFollowUpsPage = lazy(() => import("../modules/telecaller/pages/TelecallerFollowUpsPage"));
const TelecallerReportsPage = lazy(() => import("../modules/telecaller/pages/TelecallerReportsPage"));

const ShiftList = lazy(() => import("../modules/shifts/pages/ShiftList"));
const ShiftForm = lazy(() => import("../modules/shifts/pages/ShiftForm"));

const MachineList = lazy(() => import("../modules/machines/pages/MachineList"));
const SupplierFormPage = lazy(() => import("../modules/supplier/pages/SupplierForm"));
// const SupplierMaterialPricingList = lazy(() => import("../modules/supplier/pages/Suppliermaterialpricinglist"));

// Products

const ProductForm = lazy(() => import("../modules/product/pages/ProductForm"));



// Administration
// const UserList = lazy(() => import("../modules/users/pages/UserList"));

// const PermissionList = lazy(() => import("../modules/permissions/pages/PermissionList"));


// HR

// Product Master Attributes




// New modules
const MachineForm = lazy(() => import("../modules/machines/pages/MachineForm"));

// ===========================================================================
// STORES & LOCATIONS
// ===========================================================================
const StorageStoreList = lazy(() => import("../modules/storage-stores/pages/StorageStoreList"));
const StorageStoreForm = lazy(() => import("../modules/storage-stores/pages/StorageStoreForm"));
// ===========================================================================
// INVENTORY
// ===========================================================================
const StockList = lazy(() => import("../modules/stock/pages/StockList"));
const FinishedStockList = lazy(() => import("../modules/finished-stock/pages/FinishedStockList"));
const FinishedStockCreate = lazy(() => import("../modules/finished-stock/pages/FinishedStockCreate"));
const FinishedStockEdit = lazy(() => import("../modules/finished-stock/pages/FinishedStockEdit"));

const StockAdjustmentList = lazy(() => import("../modules/stock-adjustments/pages/StockAdjustmentList"));
const StockAdjustmentForm = lazy(() => import("../modules/stock-adjustments/pages/StockAdjustmentForm"));
const StockAdjustmentView = lazy(() => import("../modules/stock-adjustments/pages/StockAdjustmentView"));
const StockJournalListPage = lazy(() => import("../modules/stock-journal/pages/StockJournalListPage"));
const StockJournalFormPage = lazy(() => import("../modules/stock-journal/pages/StockJournalFormPage"));
const StockLedgerPage = lazy(() => import("../modules/stock-ledger/pages/StockLedgerPage"));

const EodStockList = lazy(() => import("../modules/Eodstock/pages/EodStockList"));

const WastageStockList = lazy(() => import("../modules/wastage-stock/pages/WastageStockList"));
const WastageStockCreate = lazy(() => import("../modules/wastage-stock/pages/WastageStockCreate"));
const WastageStockEdit = lazy(() => import("../modules/wastage-stock/pages/WastageStockEdit"));

// ===========================================================================
// PRODUCTION & PLANNING
// ===========================================================================
const ProductionOrderList = lazy(() => import("../modules/production-orders/pages/ProductionOrderList"));
const ProductionOrderCreate = lazy(() => import("../modules/production-orders/pages/ProductionOrderCreate"));
const ProductionOrderHistoryView = lazy(() => import("../modules/production-orders/pages/ProductionOrderHistoryView"));
const WeeklyPlanView = lazy(() => import("../modules/production-orders/pages/WeeklyPlanView"));


const DailyProductionPlanningPage = lazy(() => import("../modules/daily-machine-planning/pages/DailyProductionPlanningPage"));
const DailyPlanCreate = lazy(() => import("../modules/daily-machine-planning/pages/DailyPlanCreate"));
const DailyPlanViewPage = lazy(() => import("../modules/daily-machine-planning/pages/DailyPlanViewPage"));
const DailyReportPage = lazy(() => import("../modules/daily-machine-planning/pages/DailyReportPage"));
const HourlyProductionEntryPage = lazy(() => import("../modules/daily-machine-planning/pages/HourlyProductionEntryPage"));

const ShiftExecutionBoard = lazy(() => import("../modules/shift-execution/pages/ShiftExecutionBoard"));

// Goods Dispatch
const GoodsDispatchList = lazy(() => import("../modules/goods-dispatch/pages/GoodsDispatchList"));
const GoodsDispatchCreate = lazy(() => import("../modules/goods-dispatch/pages/GoodsDispatchCreate"));
const GoodsDispatchView = lazy(() => import("../modules/goods-dispatch/pages/GoodsDispatchView"));

// ===========================================================================
// REPORTS
// ===========================================================================
const SalesReportsCenter = lazy(() => import("../modules/reports/pages/SalesReportsCenter"));
const PurchaseReportsCenter = lazy(() => import("../modules/reports/pages/PurchaseReportsCenter"));
const InventoryReportsCenter = lazy(() => import("../modules/reports/pages/InventoryReportsCenter"));
const ProductionReportsCenter = lazy(() => import("../modules/reports/pages/ProductionReportsCenter"));
const HighestProductionLeaderboardPage = lazy(() => import("../modules/reports/pages/HighestProductionLeaderboardPage"));

// ===========================================================================
// SALES
// ===========================================================================
const CustomerListPage = lazy(() => import("../modules/customers/pages/CustomerListPage"));
const CustomerFormPage = lazy(() => import("../modules/customers/pages/CustomerFormPage"));

const AllSalesOrderList = lazy(() => import("../modules/sales/salesorder/AllSalesOrderList"));
const SalesOrderCreate = lazy(() => import("../modules/sales/salesorder/CreateOrder"));
const OrderDetails = lazy(() => import("../modules/sales/salesorder/SalesOrderDetail"));

const QuotationList = lazy(() => import("../modules/sales/quatation/QuatationList"));
const QuotationCreate = lazy(() => import("../modules/sales/quatation/CreateQuatation"));

const SalesInvoiceList = lazy(() => import("../modules/sales-order-invoice/SalesInvoiceList"));
const SalesInvoiceForm = lazy(() => import("../modules/sales-order-invoice/SalesInvoiceCreate"));
const SalesInvoiceView = lazy(() => import("../modules/sales-order-invoice/SalesInvoiceView"));

// ===========================================================================
// PURCHASE
// ===========================================================================
const SupplierListPage = lazy(() => import("../modules/supplier/pages/SupplierList"));

const SupplierMaterialPricingList = lazy(() => import("../modules/supplier/pages/Suppliermaterialpricinglist"));

const PurchaseOrderListPage = lazy(() => import("../modules/purchase/purchase-order/pages/PurchaseOrderListPage"));

// Purchase Order Module

const PurchaseOrderForm = lazy(() => import("../modules/purchase/purchase-order/pages/PurchaseOrderForm"));


const ExpenseListPage = lazy(() => import("../modules/expenses/ExpenseListPage"));
const ExpenseAddPage = lazy(() => import("../modules/expenses/ExpenseAddPage"));
const ExpenseEditPage = lazy(() => import("../modules/expenses/ExpenseEditPage"));
const ExpenseModifyPickerPage = lazy(() => import("../modules/expenses/ExpenseModifyPickerPage"));

const InvoiceList = lazy(() => import("../modules/purchase/purchase-order/invoice/InvoiceList"));
const InvoiceDetail = lazy(() => import("../modules/purchase/purchase-order/upcoming-orders/InvoiceDetailPage"));
const GrnInvoiceViewPage = lazy(() => import("../modules/purchase/purchase-order/invoice/GrnInvoiceViewPage"));
const PoInvoicePage = lazy(() => import("../modules/purchase/purchase-order/invoice/PoInvoicePage"));

// ===========================================================================
// ACCOUNTS & FINANCIALS
// Most of these also have a default export; the three at the bottom are named
// exports only, so their lazy import has to remap the name onto `default`.
// ===========================================================================
const AmountPayablePage = lazy(() => import("../modules/accounts/pages/payable/AmountPayablePage"));
const AmountReceivablePage = lazy(() => import("../modules/accounts/pages/receivable/AmountReceivablePage"));
const SupplierBreakdownPage = lazy(() => import("../modules/accounts/pages/payable/SupplierBreakdownPage"));
const CustomerBreakdownPage = lazy(() => import("../modules/accounts/pages/receivable/CustomerBreakdownPage"));
const LedgerStatementPage = lazy(() => import("../modules/accounts/pages/ledger-statement/LedgerStatementPage"));
const ChartOfAccountsPage = lazy(() => import("../modules/accounts/pages/chart-of-accounts/ChartOfAccountsPage"));
const BankAccountsPage = lazy(() => import("../modules/accounts/pages/bank/BankAccountsPage"));
const DayBookPage = lazy(() => import("../modules/accounts/pages/day-book/DayBookPage"));
const BankStatementPage = lazy(() => import("../modules/accounts/pages/bank/BankStatementPage"));
const PaymentVoucherPage = lazy(() => import("../modules/accounts/pages/vouchers/PaymentVoucherPage"));
const PaymentVoucherAddPage = lazy(() => import("../modules/accounts/pages/vouchers/PaymentVoucherAddPage"));
const PaymentVoucherEditPage = lazy(() => import("../modules/accounts/pages/vouchers/PaymentVoucherEditPage"));
const PaymentVoucherModifyPickerPage = lazy(() => import("../modules/accounts/pages/vouchers/PaymentVoucherModifyPickerPage"));
const ReceiptVoucherPage = lazy(() => import("../modules/accounts/pages/vouchers/ReceiptVoucherPage"));
const ReceiptVoucherAddPage = lazy(() => import("../modules/accounts/pages/vouchers/ReceiptVoucherAddPage"));
const ReceiptVoucherEditPage = lazy(() => import("../modules/accounts/pages/vouchers/ReceiptVoucherEditPage"));
const ReceiptVoucherModifyPickerPage = lazy(() => import("../modules/accounts/pages/vouchers/ReceiptVoucherModifyPickerPage"));
const JournalEntryPage = lazy(() => import("../modules/accounts/pages/vouchers/JournalEntryPage"));
const JournalEntryAddPage = lazy(() => import("../modules/accounts/pages/vouchers/JournalEntryAddPage"));
const JournalEntryEditPage = lazy(() => import("../modules/accounts/pages/vouchers/JournalEntryEditPage"));
const JournalEntryModifyPickerPage = lazy(() => import("../modules/accounts/pages/vouchers/JournalEntryModifyPickerPage"));
const ContraVoucherPage = lazy(() => import("../modules/accounts/pages/vouchers/ContraVoucherPage"));
const ContraVoucherAddPage = lazy(() => import("../modules/accounts/pages/vouchers/ContraVoucherAddPage"));
const ContraVoucherEditPage = lazy(() => import("../modules/accounts/pages/vouchers/ContraVoucherEditPage"));
const ContraVoucherModifyPickerPage = lazy(() => import("../modules/accounts/pages/vouchers/ContraVoucherModifyPickerPage"));
const TrialBalancePage = lazy(() => import("../modules/accounts/pages/reports/TrialBalancePage"));
const BalanceSheetPage = lazy(() => import("../modules/accounts/pages/reports/BalanceSheetPage"));
const BalanceSheetGroupPage = lazy(() => import("../modules/accounts/pages/reports/BalanceSheetGroupPage"));
const ProfitLossPage = lazy(() => import("../modules/accounts/pages/reports/ProfitLossPage"));

const SalesReturnPage = lazy(() =>
  import("../modules/accounts/pages/returns/SalesReturnPage").then((m) => ({ default: m.SalesReturnPage }))
);
const SalesReturnCreatePage = lazy(() =>
  import("../modules/accounts/pages/returns/SalesReturnCreatePage").then((m) => ({ default: m.SalesReturnCreatePage }))
);
const SalesReturnView = lazy(() => import("../modules/accounts/pages/returns/SalesReturnView"));
const PurchaseReturnPage = lazy(() =>
  import("../modules/accounts/pages/returns/PurchaseReturnPage").then((m) => ({ default: m.PurchaseReturnPage }))
);
const PurchaseReturnCreatePage = lazy(() =>
  import("../modules/accounts/pages/returns/PurchaseReturnCreatePage").then((m) => ({ default: m.PurchaseReturnCreatePage }))
);

// ===========================================================================
// PAYROLL
// ===========================================================================
const PayrollDashboard = lazy(() => import("../modules/payroll/pages/PayrollDashboard"));
const PayrollRun = lazy(() => import("../modules/payroll/pages/PayrollRun"));
const PayrollSettings = lazy(() => import("../modules/payroll/pages/PayrollSettings"));
const AttendancePage = lazy(() => import("../modules/payroll/pages/AttendancePage"));
const SalaryAdvancePage = lazy(() => import("../modules/payroll/pages/SalaryAdvancePage"));
const SalaryAdvanceAddPage = lazy(() => import("../modules/payroll/pages/SalaryAdvanceAddPage"));
const MonthlyPayrollReport = lazy(() => import("../modules/payroll/pages/MonthlyPayrollReport"));
const WeeklyPayrollReport = lazy(() => import("../modules/payroll/pages/WeeklyPayrollReport"));
const BonusCalculationPage = lazy(() => import("../modules/payroll/pages/BonusCalculationPage"));

const RecordAuditHistoryPage = lazy(() => import("../pages/RecordAuditHistoryPage"));

// ===========================================================================
// BACKUP & RESTORE
// ===========================================================================
const BackupSchedulesPage = lazy(() => import("../modules/backup-restore/pages/BackupSchedulesPage"));
const BackupCreatePage = lazy(() => import("../modules/backup-restore/pages/BackupCreatePage"));
const BackupExportPage = lazy(() => import("../modules/backup-restore/pages/BackupExportPage"));
const BackupScheduleCreatePage = lazy(() => import("../modules/backup-restore/pages/BackupScheduleCreatePage"));
const BackupHistoryPage = lazy(() => import("../modules/backup-restore/pages/BackupHistoryPage"));
const UploadBackupPage = lazy(() => import("../modules/backup-restore/pages/UploadBackupPage"));
const RestoreBackupPage = lazy(() => import("../modules/backup-restore/pages/RestoreBackupPage"));
const RestoreHistoryVerifyPage = lazy(() => import("../modules/backup-restore/pages/RestoreHistoryVerifyPage"));
const FinancialYearRolloverPage = lazy(() => import("../modules/backup-restore/pages/FinancialYearRolloverPage"));
const FinancialYearCreatePage = lazy(() => import("../modules/backup-restore/pages/FinancialYearCreatePage"));
const ClearLiveDataPage = lazy(() => import("../modules/backup-restore/pages/ClearLiveDataPage"));

const LoadingFallback = () => <CommonLoader text="Loading..." />;


const AppRoutes = () => {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <Routes>

        {/* Protected Routes */}
        <Route element={<ProtectedRoute />}>
          {/* Onboarding Route (Rendered without BaseLayout) */}
          <Route path="/company/create" element={<CompanySettings />} />

          {/* TV Dashboard — full-screen, no navbar/footer */}
          <Route path="/tv-dashboard" element={<TvDashboard />} />

          <Route element={<BaseLayout />}>

            {/* ================================================================= */}
            {/* CORE & DASHBOARD                                                  */}
            {/* ================================================================= */}
            <Route element={<ProtectedRoute permissionAny={[
              "dash-overview.view",
              "dash-trend.view",
              "dash-tasks.view",
              "dash-recent-sales.view",
              "dash-alerts.view",
              "dash-recent-transactions.view",
              "dash-top-products.view",
              "dash-purchase-overdue.view",
              "dash-payment-overdue.view",
              "dash-customer-report.view",
              "dash-sales-map.view",
              "dash-inventory.view",
            ]} />}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
            </Route>
            <Route path="/company/edit" element={<CompanySettings />} />
            <Route path="/settings" element={<Settings />} />

            {/* Administration pages that ship their own `.inner-container` */}
            <Route element={<ProtectedRoute permission="users.view" />}>
              <Route path="/users" element={<UserList />} />
            </Route>
            <Route element={<ProtectedRoute permission="permissions.view" />}>
              <Route path="/permissions" element={<PermissionList />} />
            </Route>

            {/* ================================================================= */}
            {/* LIST / CONTENT PAGES                                              */}
            {/* Everything below used to be reached through a `*Tabs` wrapper;    */}
            {/* PageContainer supplies the shell those wrappers used to add.      */}
            {/* ================================================================= */}
            <Route element={<PageContainer />}>

              {/* ---------- Organization & Settings ---------- */}
              <Route path="/company/view" element={<ProfilePage />} />
              <Route path="/settings/company" element={<CompanySettings />} />
              <Route path="/whatsapp" element={<WhatsappSettings />} />
              <Route path="/email-config" element={<EmailConfigPage />} />
              <Route path="/settings/invoice" element={<InvoiceSettings />} />
              <Route element={<ProtectedRoute permission="audit-reports.view" />}>
                <Route path="/audit-logs" element={<AuditLogPage />} />
              </Route>

              <Route element={<ProtectedRoute permission="profile.view" />}>
                <Route path="/profile" element={<ProfilePage />} />
              </Route>
              <Route element={<ProtectedRoute permission="roles.view" />}>
                <Route path="/roles" element={<RoleList />} />
              </Route>
              <Route element={<ProtectedRoute permission="role-permissions.view" />}>
                <Route path="/role-permissions" element={<RolePermissionMapping />} />
              </Route>
              <Route element={<ProtectedRoute permission="departments.view" />}>
                <Route path="/departments" element={<DepartmentList />} />
              </Route>

              {/* ---------- Category Master ---------- */}
              <Route element={<ProtectedRoute permission="categories.view" />}>
                <Route path="/categories" element={<CategoryList />} />
              </Route>

              {/* ---------- Product Master ---------- */}
              <Route element={<ProtectedRoute permission="products.view" />}>
                <Route path="/products" element={<ProductList />} />
              </Route>
              <Route element={<ProtectedRoute permission="uoms.view" />}>
                <Route path="/uoms" element={<UomList />} />
              </Route>
              <Route element={<ProtectedRoute permission="raw_materials.view" />}>
                <Route path="/raw-materials" element={<RawMaterialList />} />
              </Route>
              <Route element={<ProtectedRoute permission="wastage-store.view" />}>
                <Route path="/wastage-store" element={<WastageStoreList />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales_products.view" />}>
                <Route path="/sales-products" element={<SalesProductList />} />
              </Route>

              {/* ---------- HR & Organization ---------- */}
              <Route element={<ProtectedRoute permission="employees.view" />}>
                <Route path="/employees" element={<EmployeeList />} />
              </Route>
              
              {/* ---------- Sales Reps Management ---------- */}
              <Route element={<ProtectedRoute permission="sales-reps.view" />}>
                <Route path="/sales-reps" element={<SalesRepListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-reps.create" />}>
                <Route path="/sales-reps/create" element={<SalesRepFormPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-reps.edit" />}>
                <Route path="/sales-reps/edit/:id" element={<SalesRepFormPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-rep-daily-log.view" />}>
                <Route path="/sales-reps/daily-log" element={<SalesRepDailyLogPage />} />
                <Route path="/sales-reps/:id/daily-log" element={<SalesRepDailyLogPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-rep-reminders.view" />}>
                <Route path="/sales-reps/reminders" element={<SalesRepRemindersPage />} />
                <Route path="/sales-reps/:id/reminders" element={<SalesRepRemindersPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-rep-daily-log.view" />}>
                <Route path="/sales-reps/cheques" element={<SalesRepChequeTransfersPage />} />
              </Route>

              {/* ---------- Telecaller Management ---------- */}
              <Route element={<ProtectedRoute permission="telecaller-dashboard.view" />}>
                <Route path="/telecallers/dashboard" element={<TelecallerDashboardPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecallers.view" />}>
                <Route path="/telecallers" element={<TelecallerListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecallers.create" />}>
                <Route path="/telecallers/create" element={<TelecallerFormPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecallers.edit" />}>
                <Route path="/telecallers/edit/:id" element={<TelecallerFormPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecaller-calls.view" />}>
                <Route path="/telecallers/workspace" element={<TelecallerWorkspacePage />} />
                <Route path="/telecallers/call-history" element={<TelecallerCallHistoryPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecaller-calls.create" />}>
                <Route path="/telecallers/calls/create" element={<TelecallerCallCreatePage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecaller-followups.view" />}>
                <Route path="/telecallers/follow-ups" element={<TelecallerFollowUpsPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="telecaller-reports.view" />}>
                <Route path="/telecallers/reports" element={<TelecallerReportsPage />} />
              </Route>

              <Route element={<ProtectedRoute permission="shifts.view" />}>
                <Route path="/shifts" element={<ShiftList />} />
              </Route>
              <Route element={<ProtectedRoute permission="machines.view" />}>
                <Route path="/machines" element={<MachineList />} />
              </Route>

              {/* ---------- Stores & Locations ---------- */}
              <Route element={<ProtectedRoute permission="stores.view" />}>
                <Route path="/storage-stores" element={<StorageStoreList />} />
              </Route>
              <Route element={<ProtectedRoute permission="stores.create" />}>
                <Route path="/storage-stores/create" element={<StorageStoreForm />} />
              </Route>
              <Route element={<ProtectedRoute permission="stores.edit" />}>
                <Route path="/storage-stores/edit/:id" element={<StorageStoreForm />} />
              </Route>
              {/* ---------- Inventory ---------- */}
              <Route element={<ProtectedRoute permission="raw_material_stocks.view" />}>
                <Route path="/stock" element={<StockList />} />
              </Route>
              <Route element={<ProtectedRoute permission="finished_goods_stocks.view" />}>
                <Route path="/finished-stock" element={<FinishedStockList />} />
              </Route>
              <Route element={<ProtectedRoute permission="stock-adjustments.view" />}>
                <Route path="/inventory/stock-adjustments" element={<StockAdjustmentList />} />
              </Route>
              <Route element={<ProtectedRoute permission="stock-journal.view" />}>
                <Route path="/inventory/stock-journal" element={<StockJournalListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="eod-stock.view" />}>
                <Route path="/inventory/eod-stock" element={<EodStockList />} />
              </Route>
              <Route element={<ProtectedRoute permission="stock-ledger.view" />}>
                <Route path="/inventory/stock-ledger" element={<StockLedgerPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="wastage-stock.view" />}>
                <Route path="/wastage-stock" element={<WastageStockList />} />
              </Route>

              {/* ---------- Production & Planning ---------- */}
              <Route element={<ProtectedRoute permission="production_orders.view" />}>
                <Route path="/production-orders" element={<ProductionOrderList />} />
                <Route path="/approved-sales-orders" element={<ProductionOrderList />} />
              </Route>
              <Route element={<ProtectedRoute permission="oee-dashboard.view" />}>
                <Route path="/oee-dashboard" element={<OeeDashboard />} />
              </Route>

              <Route element={<ProtectedRoute permission="daily-machine-planning.view" />}>
                <Route path="/daily-machine-planning" element={<DailyProductionPlanningPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="goods-dispatch.view" />}>
                <Route path="/production/goods-dispatch" element={<GoodsDispatchList />} />
              </Route>

              {/* ---------- Reports ---------- */}
              <Route element={<ProtectedRoute permission="sales-reports.view" />}>
                <Route path="/reports/sales" element={<SalesReportsCenter />} />
              </Route>
              <Route element={<ProtectedRoute permission="purchase-reports.view" />}>
                <Route path="/reports/purchase" element={<PurchaseReportsCenter />} />
              </Route>
              <Route element={<ProtectedRoute permission="inventory-reports.view" />}>
                <Route path="/reports/inventory" element={<InventoryReportsCenter />} />
              </Route>
              <Route element={<ProtectedRoute permission="production-reports.view" />}>
                <Route path="/reports/production" element={<ProductionReportsCenter />} />
                <Route path="/reports/highest-production" element={<HighestProductionLeaderboardPage />} />
              </Route>

              {/* ---------- Sales ---------- */}
              <Route element={<ProtectedRoute permission="customers.view" />}>
                <Route path="/customers" element={<CustomerListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-orders.view" />}>
                <Route path="/sales-order" element={<AllSalesOrderList />} />
              </Route>
              <Route element={<ProtectedRoute permission="quotations.view" />}>
                <Route path="/quatation-order" element={<QuotationList />} />
              </Route>
              <Route element={<ProtectedRoute permission="sales-invoices.view" />}>
                <Route path="/sales-invoices" element={<SalesInvoiceList />} />
              </Route>
              <Route element={<ProtectedRoute permissionAny={["sales-returns.view", "sales-invoices.view"]} />}>
                <Route path="/sales-returns" element={<SalesReturnPage />} />
              </Route>

              {/* ---------- Purchase ---------- */}
              <Route element={<ProtectedRoute permission="suppliers.view" />}>
                <Route path="/suppliers" element={<SupplierListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="purchaseOrders.view" />}>
                <Route path="/purchase-orders" element={<PurchaseOrderListPage />} />
              </Route>
              <Route element={<ProtectedRoute permission="invoice.view" />}>
                <Route path="/invoice" element={<InvoiceList />} />
              </Route>
              <Route element={<ProtectedRoute permissionAny={["purchase-returns.view", "purchaseOrders.view"]} />}>
                <Route path="/purchase-returns" element={<PurchaseReturnPage />} />
              </Route>

              {/* ---------- Accounts & Financials ---------- */}
              <Route element={<ProtectedRoute permissionAny={["accounts.view", "payable.view", "receivable.view", "vouchers.view", "chart-of-accounts.view"]} />}>
                <Route path="/accounts/payable" element={<AmountPayablePage />} />
                <Route path="/accounts/receivable" element={<AmountReceivablePage />} />
                <Route path="/accounts/ledger-statement" element={<LedgerStatementPage />} />
                <Route path="/accounts/ledger-statement/merged" element={<LedgerStatementPage />} />
                <Route path="/accounts/chart-of-accounts" element={<ChartOfAccountsPage />} />
                <Route path="/accounts/bank-accounts" element={<BankAccountsPage />} />
                <Route path="/accounts/day-book" element={<DayBookPage />} />
                <Route path="/accounts/payment-voucher" element={<PaymentVoucherPage />} />
                <Route path="/accounts/receipt-voucher" element={<ReceiptVoucherPage />} />
                <Route path="/accounts/journal-entry" element={<JournalEntryPage />} />
                <Route path="/accounts/contra-entry" element={<ContraVoucherPage />} />
                <Route path="/accounts/trial-balance" element={<TrialBalancePage />} />
                <Route path="/accounts/balance-sheet" element={<BalanceSheetPage />} />
                <Route path="/accounts/balance-sheet/group" element={<BalanceSheetGroupPage />} />
                <Route path="/accounts/profit-loss" element={<ProfitLossPage />} />
              </Route>

              {/* ---------- Audit History ---------- */}
              <Route path="/audit-history" element={<RecordAuditHistoryPage />} />

            </Route>
            {/* ================= end of PageContainer group ==================== */}

            {/* ================================================================= */}
            {/* FULL-WIDTH PAGES (forms, detail views, dashboards)                */}
            {/* ================================================================= */}

            {/* ---------- Backup & Restore ---------- */}
            <Route element={<ProtectedRoute permission="backup-restore.view" />}>
              <Route path="/backup-restore/backups" element={<BackupSchedulesPage />} />
              <Route path="/backup-restore/history" element={<BackupHistoryPage />} />
              <Route path="/backup-restore/restores" element={<RestoreHistoryVerifyPage />} />
              <Route path="/backup-restore/financial-year" element={<FinancialYearRolloverPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="backup-restore.create" />}>
              <Route path="/backup-restore/backups/create" element={<BackupCreatePage />} />
              <Route path="/backup-restore/backups/schedule" element={<BackupScheduleCreatePage />} />
              <Route path="/backup-restore/financial-year/create" element={<FinancialYearCreatePage />} />
            </Route>
            <Route element={<ProtectedRoute permission="backup-restore.export" />}>
              <Route path="/backup-restore/backups/export" element={<BackupExportPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="backup-restore.restore" />}>
              <Route path="/backup-restore/upload" element={<UploadBackupPage />} />
              <Route path="/backup-restore/restore" element={<RestoreBackupPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="backup-restore.delete" />}>
              <Route path="/backup-restore/clear-live" element={<ClearLiveDataPage />} />
            </Route>

            {/* ---------- Accounts Voucher Add Pages + Bank Statement ---------- */}
            <Route element={<ProtectedRoute permissionAny={["vouchers.view", "accounts.view"]} />}>
              <Route path="/accounts/payment-voucher/add" element={<PaymentVoucherAddPage />} />
              <Route path="/accounts/payment-voucher/edit/:id" element={<PaymentVoucherEditPage />} />
              <Route path="/accounts/payment-voucher/modify" element={<PaymentVoucherModifyPickerPage />} />
              <Route path="/accounts/receipt-voucher/add" element={<ReceiptVoucherAddPage />} />
              <Route path="/accounts/receipt-voucher/edit/:id" element={<ReceiptVoucherEditPage />} />
              <Route path="/accounts/receipt-voucher/modify" element={<ReceiptVoucherModifyPickerPage />} />
              <Route path="/accounts/journal-entry/add" element={<JournalEntryAddPage />} />
              <Route path="/accounts/journal-entry/edit/:id" element={<JournalEntryEditPage />} />
              <Route path="/accounts/journal-entry/modify" element={<JournalEntryModifyPickerPage />} />
              <Route path="/accounts/contra-entry/add" element={<ContraVoucherAddPage />} />
              <Route path="/accounts/contra-entry/edit/:id" element={<ContraVoucherEditPage />} />
              <Route path="/accounts/contra-entry/modify" element={<ContraVoucherModifyPickerPage />} />
              <Route path="/expenses" element={<ExpenseListPage />} />
              <Route path="/expenses/add" element={<ExpenseAddPage />} />
              <Route path="/expenses/edit/:id" element={<ExpenseEditPage />} />
              <Route path="/expenses/modify" element={<ExpenseModifyPickerPage />} />
              <Route path="/accounts/bank-accounts/:id" element={<BankStatementPage />} />
            </Route>

            {/* ---------- Categories ---------- */}
            <Route element={<ProtectedRoute permission="categories.create" />}>
              <Route path="/categories/create" element={<CategoryForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="categories.edit" />}>
              <Route path="/categories/edit/:id" element={<CategoryForm />} />
            </Route>

            {/* ---------- Customers ---------- */}
            <Route element={<ProtectedRoute permission="customers.create" />}>
              <Route path="/customers/create" element={<CustomerFormPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="customers.edit" />}>
              <Route path="/customers/edit/:id" element={<CustomerFormPage />} />
            </Route>

            {/* ---------- Suppliers ---------- */}
            <Route element={<ProtectedRoute permission="suppliers.create" />}>
              <Route path="/suppliers/create" element={<SupplierFormPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="suppliers.edit" />}>
              <Route path="/suppliers/edit/:id" element={<SupplierFormPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="supplierpricelist.view" />}>
              <Route path="/suppliers/:supplierId/material-prices" element={<SupplierMaterialPricingList />} />
            </Route>

            {/* ---------- Employees ---------- */}
            <Route element={<ProtectedRoute permission="employees.create" />}>
              <Route path="/employees/create" element={<EmployeeForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="employees.view" />}>
              <Route path="/employees/view/:id" element={<EmployeeViewPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="employees.edit" />}>
              <Route path="/employees/edit/:id" element={<EmployeeForm />} />
            </Route>

            {/* ---------- Products ---------- */}
            <Route element={<ProtectedRoute permission="products.create" />}>
              <Route path="/products/create" element={<ProductForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="products.edit" />}>
              <Route path="/products/edit/:id" element={<ProductForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales_products.create" />}>
              <Route path="/sales-products/create" element={<SalesProductForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales_products.edit" />}>
              <Route path="/sales-products/edit/:id" element={<SalesProductForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="raw_materials.create" />}>
              <Route path="/raw-materials/create" element={<RawMaterialForm />} />
              <Route path="/wastage-store/create" element={<WastageStoreForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="raw_materials.edit" />}>
              <Route path="/raw-materials/edit/:id" element={<RawMaterialForm />} />
              <Route path="/wastage-store/edit/:id" element={<WastageStoreForm />} />
            </Route>

            {/* ---------- Machines & Shifts ---------- */}
            <Route element={<ProtectedRoute permission="machines.create" />}>
              <Route path="/machines/create" element={<MachineForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="machines.edit" />}>
              <Route path="/machines/edit/:id" element={<MachineForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="shifts.create" />}>
              <Route path="/shifts/create" element={<ShiftForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="shifts.edit" />}>
              <Route path="/shifts/edit/:id" element={<ShiftForm />} />
            </Route>

            {/* ---------- Inventory ---------- */}
            <Route element={<ProtectedRoute permission="stock-adjustments.view" />}>
              <Route path="/inventory/stock-adjustments/view/:id" element={<StockAdjustmentView />} />
            </Route>
            <Route element={<ProtectedRoute permission="stock-adjustments.create" />}>
              <Route path="/inventory/stock-adjustments/create" element={<StockAdjustmentForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="stock-adjustments.edit" />}>
              <Route path="/inventory/stock-adjustments/edit/:id" element={<StockAdjustmentForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="stock-journal.create" />}>
              <Route path="/inventory/stock-journal/create" element={<StockJournalFormPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="stock-journal.edit" />}>
              <Route path="/inventory/stock-journal/edit/:id" element={<StockJournalFormPage />} />
            </Route>
            <Route element={<ProtectedRoute permission="wastage-stock.create" />}>
              <Route path="/wastage-stock/create" element={<WastageStockCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="wastage-stock.edit" />}>
              <Route path="/wastage-stock/edit/:id" element={<WastageStockEdit />} />
            </Route>
            <Route element={<ProtectedRoute permission="finished_goods_stocks.create" />}>
              <Route path="/finished-stock/create" element={<FinishedStockCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="finished_goods_stocks.edit" />}>
              <Route path="/finished-stock/edit/:id" element={<FinishedStockEdit />} />
            </Route>

            {/* ---------- Production ---------- */}

            <Route element={<ProtectedRoute permissionAny={["daily-machine-planning.view", "daily-machine-planning.create", "daily-machine-planning.edit"]} />}>
              <Route path="/daily-machine-planning/view/:id" element={<DailyPlanViewPage />} />
              <Route path="/daily-machine-planning/report" element={<DailyReportPage />} />
              <Route path="/daily-machine-planning/hourly/:id" element={<HourlyProductionEntryPage />} />
              <Route path="/daily-machine-planning/hourly" element={<HourlyProductionEntryPage />} />
              <Route path="/daily-production-plans/view/:id" element={<DailyPlanViewPage />} />
              <Route path="/daily-production-plans/hourly/:id" element={<HourlyProductionEntryPage />} />
              <Route path="/daily-production-plans/hourly" element={<HourlyProductionEntryPage />} />
            </Route>
            <Route element={<ProtectedRoute permissionAny={["daily-machine-planning.create", "daily-machine-planning.edit"]} />}>
              <Route path="/daily-production-plans/create" element={<DailyPlanCreate />} />
              <Route path="/daily-production-plans/edit/:id" element={<DailyPlanCreate />} />
              <Route path="/daily-production-plans/edit" element={<DailyPlanCreate />} />
              <Route path="/daily-machine-planning/create" element={<DailyPlanCreate />} />
              <Route path="/daily-machine-planning/edit/:id" element={<DailyPlanCreate />} />
              <Route path="/daily-machine-planning/edit" element={<DailyPlanCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="shift-execution.view" />}>
              <Route path="/shift-execution" element={<ShiftExecutionBoard />} />
            </Route>
            <Route element={<ProtectedRoute permission="production_orders.view" />}>
              <Route path="/production-dashboard" element={<ProductionDashboard />} />
              <Route path="/production-orders/weekly-plan/:baseId" element={<WeeklyPlanView />} />
              <Route path="/production-orders/weekly-plan" element={<WeeklyPlanView />} />
              <Route path="/production-orders/history/view/:id" element={<ProductionOrderHistoryView />} />
            </Route>
            <Route element={<ProtectedRoute permission="production_orders.create" />}>
              <Route path="/production-orders/create" element={<ProductionOrderCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="production_orders.edit" />}>
              <Route path="/production-orders/edit/:id" element={<ProductionOrderCreate />} />
            </Route>

            {/* ---------- Goods Dispatch ---------- */}
            <Route element={<ProtectedRoute permission="goods-dispatch.view" />}>
              <Route path="/production/goods-dispatch/view/:id" element={<GoodsDispatchView />} />
            </Route>
            <Route element={<ProtectedRoute permission="goods-dispatch.create" />}>
              <Route path="/production/goods-dispatch/create" element={<GoodsDispatchCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="goods-dispatch.edit" />}>
              <Route path="/production/goods-dispatch/edit/:id" element={<GoodsDispatchView />} />
              <Route path="/production/goods-dispatch/approval/:id" element={<GoodsDispatchView />} />
            </Route>

            {/* ---------- Sales ---------- */}
            <Route element={<ProtectedRoute permission="sales-orders.view" />}>
              <Route path="/sales-order/details/:id" element={<OrderDetails />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales-orders.create" />}>
              <Route path="/sales-order/create" element={<SalesOrderCreate />} />
            </Route>
            <Route element={<ProtectedRoute permissionAny={["sales-orders.create", "sales-orders.view", "draft-orders.edit"]} />}>
              <Route path="/sales-order/edit/:id" element={<SalesOrderCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="draft-orders.edit" />}>
              <Route path="/draft-order/edit/:id" element={<SalesOrderCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="quotations.create" />}>
              <Route path="/quatation-order/create" element={<QuotationCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="quotations.edit" />}>
              <Route path="/quatation-order/edit/:id" element={<QuotationCreate />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales-invoices.view" />}>
              <Route path="/sales-invoices/details/:id" element={<SalesInvoiceView />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales-invoices.create" />}>
              <Route path="/sales-invoices/create" element={<SalesInvoiceForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="sales-invoices.edit" />}>
              <Route path="/sales-invoices/edit/:id" element={<SalesInvoiceForm />} />
            </Route>
            <Route element={<ProtectedRoute permissionAny={["sales-returns.view", "sales-invoices.view", "sales-orders.view"]} />}>
              <Route path="/sales-returns/details/:id" element={<SalesReturnView />} />
              <Route path="/sales-returns/create" element={<SalesReturnCreatePage />} />
              <Route path="/sales-returns/edit/:id" element={<SalesReturnCreatePage />} />
              <Route path="/accounts/sales-returns/create" element={<SalesReturnCreatePage />} />
              <Route path="/accounts/sales-returns/edit/:id" element={<SalesReturnCreatePage />} />
            </Route>
            <Route element={<ProtectedRoute permissionAny={["purchase-returns.view", "purchaseOrders.view"]} />}>
              <Route path="/purchase-returns/create" element={<PurchaseReturnCreatePage />} />
              <Route path="/purchase-returns/edit/:id" element={<PurchaseReturnCreatePage />} />
              <Route path="/accounts/purchase-returns/create" element={<PurchaseReturnCreatePage />} />
              <Route path="/accounts/purchase-returns/edit/:id" element={<PurchaseReturnCreatePage />} />
            </Route>

            {/* ---------- Purchase ---------- */}
            <Route element={<ProtectedRoute permission="purchaseOrders.view" />}>
              <Route path="/purchase-orders/view/:id" element={<PurchaseOrderForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="purchaseOrders.create" />}>
              <Route path="/purchase-orders/create" element={<PurchaseOrderForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="purchaseOrders.edit" />}>
              <Route path="/purchase-orders/edit/:id" element={<PurchaseOrderForm />} />
            </Route>
            <Route element={<ProtectedRoute permission="invoice.view" />}>
              <Route path="/invoice/details/:id" element={<GrnInvoiceViewPage />} />
              <Route path="/po-invoice/:id" element={<PoInvoicePage />} />
            </Route>
            <Route element={<ProtectedRoute permission="invoice.create" />}>
              <Route path="/invoice/create" element={<InvoiceDetail />} />
            </Route>
            <Route element={<ProtectedRoute permission="invoice.edit" />}>
              <Route path="/invoice/edit/:id" element={<InvoiceDetail />} />
            </Route>

            {/* ---------- Accounts drill-downs ---------- */}
            <Route element={<ProtectedRoute permissionAny={["accounts.view", "payable.view", "receivable.view"]} />}>
              <Route path="/accounts/payable/:supplierId" element={<SupplierBreakdownPage />} />
              <Route path="/accounts/receivable/:customerId" element={<CustomerBreakdownPage />} />
            </Route>

            {/* ---------- Payroll ---------- */}
            <Route element={<ProtectedRoute permissionAny={[
              "payroll.view",
              "payroll-run.view",
              "payroll-settings.view",
              "payroll-attendance.view",
              "payroll-advance.view",
              "payroll-bonus.view",
              "payroll-weekly-report.view",
              "payroll-monthly-report.view",
            ]} />}>
              <Route path="/payroll" element={<PayrollDashboard />} />
              <Route path="/payroll/run" element={<PayrollRun />} />
              <Route path="/payroll/settings" element={<PayrollSettings />} />
              <Route path="/payroll/attendance" element={<AttendancePage />} />
              <Route path="/payroll/advance" element={<SalaryAdvancePage />} />
              <Route path="/payroll/advance/add" element={<SalaryAdvanceAddPage />} />
              <Route path="/payroll/monthly-report" element={<MonthlyPayrollReport />} />
              <Route path="/payroll/weekly-report" element={<WeeklyPayrollReport />} />
              <Route path="/payroll/bonus" element={<BonusCalculationPage />} />
            </Route>


          </Route>
        </Route>

        {/* Public Routes */}
        <Route element={<PublicRoute />}>
          <Route path="/login" element={<LoginPage />} />
          {/* Reset Route */}
          <Route path="/reset" element={<ResetPassword />} />
        </Route>

        {/* Force Password Reset Route (First-time login / Required password reset) */}
        <Route path="/force-password-reset" element={<ForcePasswordReset />} />
        <Route path="/reset-password-required" element={<ForcePasswordReset />} />

        {/* 403 — Access Denied (outside BaseLayout so it's full-page) */}
        <Route path="/unauthorized" element={<UnauthorizedPage />} />

        {/* 404 */}
        <Route path="*" element={<NotFoundPage />} />

      </Routes>
    </Suspense >
  );
};

export default AppRoutes;
