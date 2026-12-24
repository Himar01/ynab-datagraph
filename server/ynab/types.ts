// Campos de la API de YNAB que usa la app. Los importes son enteros en miliunidades.

export interface PlanSummary {
  id: string;
  name: string;
}

export interface CurrencyFormat {
  iso_code: string;
  decimal_digits: number;
  decimal_separator: string;
  group_separator: string;
  currency_symbol: string;
  symbol_first: boolean;
  display_symbol: boolean;
}

export interface Account {
  id: string;
  name: string;
  type: string;
  on_budget: boolean;
  closed: boolean;
  balance: number;
  cleared_balance: number;
  uncleared_balance: number;
  deleted: boolean;
}

export interface CategoryGroup {
  id: string;
  name: string;
  hidden: boolean;
  internal: boolean;
  deleted: boolean;
}

export interface Category {
  id: string;
  category_group_id: string;
  name: string;
  hidden: boolean;
  internal: boolean;
  budgeted: number;
  activity: number;
  balance: number;
  deleted: boolean;
}

export interface Payee {
  id: string;
  name: string;
  transfer_account_id?: string | null;
  deleted: boolean;
}

export interface Month {
  month: string;
  income: number;
  budgeted: number;
  activity: number;
  to_be_budgeted: number;
  age_of_money?: number | null;
  deleted: boolean;
  categories?: Category[];
}

export interface Transaction {
  id: string;
  date: string;
  amount: number;
  memo?: string | null;
  cleared: string;
  approved: boolean;
  flag_color?: string | null;
  account_id: string;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  transfer_transaction_id?: string | null;
  // El otro movimiento, si YNAB lo ha emparejado con uno importado del banco. Lo llevan los dos.
  matched_transaction_id?: string | null;
  deleted: boolean;
}

export interface SubTransaction {
  id: string;
  transaction_id: string;
  amount: number;
  memo?: string | null;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  deleted: boolean;
}

export interface ScheduledTransaction {
  id: string;
  date_first: string;
  date_next: string;
  frequency: string;
  amount: number;
  memo?: string | null;
  account_id: string;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  deleted: boolean;
}

export interface Plan {
  id: string;
  name: string;
  currency_format?: CurrencyFormat | null;
  accounts?: Account[];
  category_groups?: CategoryGroup[];
  categories?: Category[];
  payees?: Payee[];
  months?: Month[];
  transactions?: Transaction[];
  subtransactions?: SubTransaction[];
  scheduled_transactions?: ScheduledTransaction[];
}

export interface PlanExport {
  plan: Plan;
  server_knowledge: number;
}
