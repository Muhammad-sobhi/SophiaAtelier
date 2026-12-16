import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient, getAllPages } from '@/lib/api-client';
import {
  DollarSign, TrendingUp, TrendingDown, Shield, SlidersHorizontal,
  X, FileText, Image as ImageIcon, Plus, CreditCard, Banknote,
  Smartphone, Building2, Wallet, ChevronRight, ChevronLeft, ChevronDown, Filter, Search,
  Trash2, Paperclip, Download, FileSpreadsheet, ArrowLeftRight, ShoppingBag, Receipt, AlertTriangle
} from 'lucide-react';
import { MultiPaymentMethodInput } from '@/components/MultiPaymentMethodInput';
import { FinanceStatsDetailModal } from '@/components/finance/FinanceStatsDetailModal';
import SupplierBalancesCard from '@/components/finance/SupplierBalancesCard';
import DressPurchasesSection from '@/components/finance/DressPurchasesSection';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';















const paymentMethodKeys = ['cash', 'credit_card', 'instapay', 'vodafone_cash', 'bank_transfer'];

const parseLocalDate = (dateStr) => {
  if (!dateStr) return new Date();
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  // handles DD-MM-YYYY format from our formatter
  if (parts[0].length === 2) return new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
  return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
};

const formatDateStr = (dateStr) => {
  if (!dateStr) return '-';
  try {
    const clean = dateStr.split('T')[0];
    const parts = clean.split('-');
    if (parts.length !== 3) return dateStr;
    const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    if (isNaN(d.getTime())) return dateStr;
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  } catch {return dateStr;}
};

const paymentMethodLabels = {
  'instapay': 'إنستاباي',
  'vodafone cash': 'فودافون كاش',
  'vodafone_cash': 'فودافون كاش',
  'bank transfer': 'تحويل بنكي',
  'bank_transfer': 'تحويل بنكي',
  'credit_card': 'فيزا / كارت',
  'cash': 'نقدي (كاش)'
};

const categoryLabels = {
  'deliveries': 'تسليمات',
  'bookings': 'حجوزات جديدة',
  'salaries': 'الرواتب',
  'operational': 'المشتريات',
  'utilities': 'المرافق والخدمات العامة',
  'transfers': 'مناقلات وسحب وإيداع',
  'manufacturing': 'التصنيع والخامات والموردين',
  'fabrics': 'خامات وأقمشة',
  'other': 'مصروفات أخرى',
  'materials': 'شراء خامات',
  'supplier_payment': 'دفعة لمورد',
  'manufacturing_wages': 'أجور عمال التصنيع',
  'deposit': 'مقدم حجز فستان',
  'balance': 'باقي مستحقات الحجز',
  'fitting_fee': 'رسوم تجربة (قياس)',
  'salary': 'رواتب موظفين',
  'loan': 'سلف موظفين',
  'cleaning': 'مصاريف تنظيف',
  'purchase': 'مشتريات قديمة (تحتاج تصنيف)',
  'dress_purchase': 'شراء فساتين (أصول)',
  'manufacturing_piece': 'أجر قطعة تصنيع',
  'maintenance': 'مصاريف صيانة',
  'transfer_out': 'مناقلة (تحويل صادر)',
  'transfer_in': 'مناقلة (تحويل وارد)',
  'owner_withdrawal': 'مسحوبات رصيد',
  'capital_deposit': 'إيداع رصيد'
};

const pmIcons = {
  'cash': Banknote, 'credit_card': CreditCard, 'instapay': Smartphone, 'vodafone_cash': Smartphone,
  'bank_transfer': Building2
};

// Maps a row from /finance/transactions (a revenue or expense tagged with `kind`) to the page's transaction shape.
const mapTransaction = (row) => {
  if (row.kind === 'revenue') {
    const val = parseFloat(row.amount || 0);
    // The section (tab) and money class come from the backend
    const mappedCat = row.tab || 'bookings';
    let txType = val >= 0 ? 'إيراد' : 'مرتجع';
    if (row.type === 'transfer_in') txType = 'مناقلة (وارد)';
    else if (row.type === 'capital_deposit') txType = 'إيداع رصيد';

    return {
      id: `revenue-${row.id}`,
      desc: row.notes || `دفعة مالية (${row.type || 'other'})`,
      type: txType,
      category: mappedCat,
      rawAmount: val,
      amount: val >= 0 ? `+${val.toLocaleString()} ج.م` : `-${Math.abs(val).toLocaleString()} ج.م`,
      date: formatDateStr(row.payment_date || ''),
      isRevenue: true,
      paymentMethod: (row.payment_method || 'cash').toLowerCase().replace(/ /g, '_'),
      clientName: row.client_name,
      dressNames: (row.dress_names || []).join('، '),
      receiptImage: row.receipt_url,
      billImage: row.bill_image_url,
      rawDate: row.payment_date ? row.payment_date.split('T')[0] : '',
      backendCategory: row.type,
      financeClass: row.finance_class,
      payments: row.payments || []
    };
  }

  const mappedCat = row.tab || 'other';
  let txType = row.finance_class === 'capital' ? 'شراء أصل' : 'مصروف';
  if (row.category === 'transfer_out') txType = 'مناقلة (صادر)';
  else if (row.category === 'owner_withdrawal') txType = 'سحب رصيد';

  return {
    id: `expense-${row.id}`,
    desc: row.description || `مصروف (${row.category || 'other'})`,
    type: txType,
    category: mappedCat,
    rawAmount: parseFloat(row.amount || 0),
    amount: `-${parseFloat(row.amount || 0).toLocaleString()} ج.م`,
    date: formatDateStr(row.date || ''),
    isRevenue: false,
    paymentMethod: (row.payment_method || 'cash').toLowerCase().replace(/ /g, '_'),
    receiptImage: row.receipt_url,
    rawDate: row.date ? row.date.split('T')[0] : '',
    backendCategory: row.category,
    financeClass: row.finance_class,
    employeeId: row.employee_id ? String(row.employee_id) : '',
    materialName: row.material_name || '',
    quantity: row.quantity != null ? parseFloat(row.quantity) : null,
    unitPrice: row.unit_price != null ? parseFloat(row.unit_price) : null
  };
};

const ITEMS_PER_PAGE = 20;

const EMPTY_SUMMARY = {
  net_revenue: 0, net_expense: 0, net_profit: 0, held_insurances: 0, total_assets: 0,
  capital_spending: 0, net_cash_flow: 0, cash_in: 0, cash_out: 0,
  operating_expense_breakdown: {}, capital_breakdown: {},
  unclassified_purchases: { count: 0, total: 0 },
  assets: { dresses: 0, materials_stock: 0, work_in_progress: 0, total: 0 },
  payables: { suppliers: 0, dress_purchases: 0, workers: 0, total: 0 },
};

// Transaction classes listed under each summary card ('' = every row: the cash box)
const STAT_CLASSES = {
  net_revenue: ['income'],
  net_expense: ['operating'],
  net_profit: ['income', 'operating'],
  capital_spending: ['capital'],
  net_cash_flow: [''],
  held_insurances: ['insurance'],
};

const money = (v) => `${(Number(v) || 0).toLocaleString()} ج.م`;

const PAGE_TABS = [
  { id: 'summary', label: 'الملخص' },
  { id: 'transactions', label: 'المعاملات' },
  { id: 'assets', label: 'الأصول والفساتين' },
  { id: 'payables', label: 'المستحقات' },
];

const toBreakdownRows = (data) => paymentMethodKeys.map((key) => {
  const { income = 0, outcome = 0, count = 0 } = data[key] || {};
  return { key, label: paymentMethodLabels[key] || key, income, outcome, balance: income - outcome, count };
});

export default function FinancePage() {
  // Current page of transactions (filtered, searched and paginated on the server)
  const [transactions, setTransactions] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoadingTransactions, setIsLoadingTransactions] = useState(true);
  const [transactionsError, setTransactionsError] = useState(false);
  const [paymentBreakdownData, setPaymentBreakdownData] = useState({});
  const [paymentTotalData, setPaymentTotalData] = useState(null);
  const transactionsRequestId = useRef(0);
  const breakdownRequestId = useRef(0);
  const [selectedTx, setSelectedTx] = useState(null);
  const [activeTab, setActiveTab] = useState('all');
  // Page section: summary | transactions | assets | payables
  const [pageTab, setPageTab] = useState('summary');
  const [isNewMenuOpen, setIsNewMenuOpen] = useState(false);
  // Per payment method totals for the date range only (summary tab)
  const [vaultBalances, setVaultBalances] = useState({});
  const [vaultTotal, setVaultTotal] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activePaymentFilter, setActivePaymentFilter] = useState(null);

  // Search & Pagination states
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  // unclassified: narrows the log to the old purchases waiting to be classified
  const [classFilter, setClassFilter] = useState('');

  // Date range filter & presets ('all' | 'today' | 'this_month' | 'last_3_months' | 'custom')
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [datePreset, setDatePreset] = useState('all');

  // Quick Receipt Preview Modal
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState(null);

  // Vault Operations State (Transfer, Deposit, Withdraw)
  const [isVaultModalOpen, setIsVaultModalOpen] = useState(false);
  const [vaultTab, setVaultTab] = useState('transfer'); // 'transfer' | 'deposit' | 'withdraw'
  const [vaultFromMethod, setVaultFromMethod] = useState('instapay');
  const [vaultToMethod, setVaultToMethod] = useState('cash');
  const [vaultAmount, setVaultAmount] = useState('');
  const [vaultDate, setVaultDate] = useState(new Date().toISOString().split('T')[0]);
  const [vaultNotes, setVaultNotes] = useState('');
  const [vaultReceipt, setVaultReceipt] = useState(null);
  const [isSubmittingVault, setIsSubmittingVault] = useState(false);

  // Stats Details Modal State
  const [selectedStatModalType, setSelectedStatModalType] = useState(null);
  const [dressesForStatModal, setDressesForStatModal] = useState([]);
  const [statModalTransactions, setStatModalTransactions] = useState([]);

  // Stats modal data is loaded only when its modal is opened
  useEffect(() => {
    if (selectedStatModalType === 'total_assets') {
      apiClient.get('/dresses?per_page=1000&include_unreceived=1').then((res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        setDressesForStatModal(list);
      }).catch(() => {});
    }
  }, [selectedStatModalType]);

  // Search the server only after typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Go back to page 1 whenever a filter changes (in the same render, so only one request is sent)
  const filterKey = [activeTab, activePaymentFilter, debouncedSearch, filterStart, filterEnd, classFilter].join('|');
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setCurrentPage(1);
  }

  const handleSelectDatePreset = (presetKey) => {
    setDatePreset(presetKey);
    const today = new Date();
    const formatYMD = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    if (presetKey === 'all') {
      setFilterStart('');
      setFilterEnd('');
    } else if (presetKey === 'today') {
      const tStr = formatYMD(today);
      setFilterStart(tStr);
      setFilterEnd(tStr);
    } else if (presetKey === 'this_month') {
      const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
      setFilterStart(formatYMD(firstDay));
      setFilterEnd(formatYMD(today));
    } else if (presetKey === 'last_3_months') {
      const threeMonthsAgo = new Date(today.getFullYear(), today.getMonth() - 2, 1);
      setFilterStart(formatYMD(threeMonthsAgo));
      setFilterEnd(formatYMD(today));
    } else if (presetKey === 'custom') {
      if (!filterStart && !filterEnd) {
        setFilterStart(formatYMD(today));
        setFilterEnd(formatYMD(today));
      }
    }
  };

  const handleExportCSV = async () => {
    let exportTransactions;
    try {
      exportTransactions = await fetchAllFilteredTransactions();
    } catch (e) {
      console.error('Failed to export transactions:', e);
      toast.error('فشل تحميل المعاملات للتصدير');
      return;
    }
    if (exportTransactions.length === 0) {
      toast.error('لا توجد معاملات لتصديرها');
      return;
    }

    const headers = [
      'رقم المعاملة',
      'التاريخ',
      'الوصف',
      'العميل / العروس',
      'نوع المعاملة',
      'التصنيف',
      'طريقة الدفع',
      'المبلغ (ج.م)',
      'يوجد إيصال'
    ];

    const rows = exportTransactions.map((t) => [
      `"${t.id}"`,
      `"${t.date}"`,
      `"${(t.desc || '').replace(/"/g, '""')}"`,
      `"${(t.clientName || '-').replace(/"/g, '""')}"`,
      `"${t.type}"`,
      `"${categoryLabels[t.category] || t.category || '-'}"`,
      `"${paymentMethodLabels[t.paymentMethod] || t.paymentMethod || 'نقدي'}"`,
      `"${t.rawAmount * (t.isRevenue ? 1 : -1)}"`,
      `"${t.receiptImage ? 'نعم' : 'لا'}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `تقرير_المعاملات_المالية_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // New Transaction Form state
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState('مصروف');
  const [newCategory, setNewCategory] = useState('other');
  const [newAmount, setNewAmount] = useState('');
  const [newDate, setNewDate] = useState(new Date().toISOString().split('T')[0]);
  const [newPaymentMethod, setNewPaymentMethod] = useState('cash');
  const [revenueSplitPayments, setRevenueSplitPayments] = useState([{ amount: '', payment_method: 'cash' }]);
  const [newReceiptImage, setNewReceiptImage] = useState(null);
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newMaterialName, setNewMaterialName] = useState('');
  const [newQuantity, setNewQuantity] = useState('');
  const [newUnitPrice, setNewUnitPrice] = useState('');
  const [employees, setEmployees] = useState(null);
  const [isSavingTx, setIsSavingTx] = useState(false);
  const [editingTxId, setEditingTxId] = useState(null);
  const [editingTxOriginalType, setEditingTxOriginalType] = useState(null);


  // Every figure is computed by the backend (/finance/summary)
  const [totals, setTotals] = useState(EMPTY_SUMMARY);

  const buildQS = useCallback(() => {
    const p = {};
    if (filterStart) p.start_date = filterStart;
    if (filterEnd) p.end_date = filterEnd;
    return new URLSearchParams(p).toString();
  }, [filterStart, filterEnd]);

  // Date range + tab + payment method + search, as sent to /finance/transactions
  const buildTransactionsQS = useCallback(() => {
    const p = new URLSearchParams(buildQS());
    if (activeTab !== 'all') p.set('tab', activeTab);
    if (activePaymentFilter) p.set('payment_method', activePaymentFilter);
    if (debouncedSearch) p.set('search', debouncedSearch);
    if (classFilter) p.set('class', classFilter);
    return p.toString();
  }, [buildQS, activeTab, activePaymentFilter, debouncedSearch, classFilter]);

  // Payment method cards follow the date range, tab and search (not the payment method filter itself)
  const loadPaymentBreakdown = useCallback(async () => {
    const requestId = ++breakdownRequestId.current;
    if (activeTab === 'all' && !debouncedSearch) return;
    const p = new URLSearchParams(buildQS());
    if (activeTab !== 'all') p.set('tab', activeTab);
    if (debouncedSearch) p.set('search', debouncedSearch);
    try {
      const res = await apiClient.get(`/finance/payment-breakdown?${p.toString()}`);
      if (requestId === breakdownRequestId.current) {
        setPaymentBreakdownData(res?.payment_breakdown || {});
        setPaymentTotalData(res?.payment_total || null);
      }
    } catch (e) {
      console.error('Failed to load payment breakdown:', e);
    }
  }, [buildQS, activeTab, debouncedSearch]);

  const summaryRequestId = useRef(0);
  const loadSummary = useCallback(async () => {
    const requestId = ++summaryRequestId.current;
    const qs = buildQS();
    await Promise.all([
      apiClient.get(`/finance/summary?${qs}`)
        .then((res) => {if (res && requestId === summaryRequestId.current) setTotals({ ...EMPTY_SUMMARY, ...res });})
        .catch((e) => console.error('Failed to load finance summary:', e)),
      apiClient.get(`/finance/payment-breakdown?${qs}`)
        .then((res) => {
          if (requestId !== summaryRequestId.current) return;
          setVaultBalances(res?.payment_breakdown || {});
          setVaultTotal(res?.payment_total || null);
        })
        .catch((e) => console.error('Failed to load vault balances:', e)),
    ]);
  }, [buildQS]);

  const loadTransactions = useCallback(async () => {
    // Ignore responses of older requests (e.g. while typing in search)
    const requestId = ++transactionsRequestId.current;
    setIsLoadingTransactions(true);
    try {
      const qs = buildTransactionsQS();
      const res = await apiClient.get(`/finance/transactions?${qs}${qs ? '&' : ''}page=${currentPage}&per_page=${ITEMS_PER_PAGE}`);
      if (requestId !== transactionsRequestId.current) return;
      if (res?.last_page && currentPage > res.last_page) {
        setCurrentPage(res.last_page);
        return;
      }
      setTransactions((res?.data || []).map(mapTransaction));
      setTotalCount(res?.total || 0);
      setTransactionsError(false);
    } catch (e) {
      if (requestId === transactionsRequestId.current) {
        console.error('Failed to load finance transactions:', e);
        setTransactions([]);
        setTotalCount(0);
        setTransactionsError(true);
      }
    } finally {
      if (requestId === transactionsRequestId.current) setIsLoadingTransactions(false);
    }
  }, [buildTransactionsQS, currentPage]);

  const loadData = useCallback(
    () => Promise.all([loadSummary(), loadPaymentBreakdown(), loadTransactions()]),
    [loadSummary, loadPaymentBreakdown, loadTransactions]
  );

  useEffect(() => {loadSummary();}, [loadSummary]);
  useEffect(() => {loadPaymentBreakdown();}, [loadPaymentBreakdown]);
  useEffect(() => {loadTransactions();}, [loadTransactions]);

  // Every matching transaction (all pages), used by the CSV export and the stats modal
  const fetchAllFilteredTransactions = useCallback(async () => {
    const rows = await getAllPages(`/finance/transactions?${buildTransactionsQS()}`);
    return rows.map(mapTransaction);
  }, [buildTransactionsQS]);

  // The rows behind a summary figure, for the same date range (the backend decides which rows count)
  useEffect(() => {
    const classes = STAT_CLASSES[selectedStatModalType];
    if (!classes) return;
    let cancelled = false;
    setStatModalTransactions([]);
    Promise.all(classes.map((cls) => {
      const p = new URLSearchParams(buildQS());
      if (cls) p.set('class', cls);
      return getAllPages(`/finance/transactions?${p.toString()}`);
    }))
      .then((lists) => {
        if (cancelled) return;
        const rows = lists.flat().map(mapTransaction);
        rows.sort((a, b) => (b.rawDate || '').localeCompare(a.rawDate || ''));
        setStatModalTransactions(rows);
      })
      .catch((e) => console.error('Failed to load transactions for stats modal:', e));
    return () => {cancelled = true;};
  }, [selectedStatModalType, buildQS]);


  // Employees for the salary expense picker, loaded the first time it is needed
  useEffect(() => {
    if (!isModalOpen || newCategory !== 'salary' || employees) return;
    apiClient.get('/employees')
      .then((res) => setEmployees(Array.isArray(res) ? res : res?.data || []))
      .catch((e) => {
        console.error('Failed to load employees:', e);
        toast.error('تعذر تحميل قائمة الموظفين');
      });
  }, [isModalOpen, newCategory, employees]);

  const handleOpenEditModal = (tx) => {
    setIsModalOpen(true);
    setEditingTxId(tx.id.replace(/^(revenue-|expense-)/, ''));
    setEditingTxOriginalType(tx.isRevenue ? 'revenue' : 'expense');
    
    setNewDesc(tx.desc || '');
    setNewType(tx.isRevenue ? 'إيراد' : 'مصروف');
    
    let frontendCat = 'other';
    if (tx.isRevenue) {
       if (tx.backendCategory === 'deposit') frontendCat = 'shop';
       else if (tx.backendCategory === 'balance') frontendCat = 'deliveries';
    } else {
       if (tx.backendCategory === 'maintenance') frontendCat = 'utilities';
       else frontendCat = tx.backendCategory || 'other';
    }
    setNewCategory(frontendCat);
    
    setNewAmount(String(Math.abs(tx.rawAmount)));
    setNewDate(tx.rawDate || new Date().toISOString().split('T')[0]);
    setNewPaymentMethod(tx.paymentMethod || 'cash');
    setNewReceiptImage(tx.receiptImage || null);
    setNewEmployeeId(tx.employeeId || '');
    setNewMaterialName(tx.materialName || '');
    setNewQuantity(tx.quantity != null ? String(tx.quantity) : '');
    setNewUnitPrice(tx.unitPrice != null ? String(tx.unitPrice) : '');
    
    const mappedPayments = tx.payments && tx.payments.length > 0 
      ? tx.payments.map(p => ({ amount: String(p.amount), payment_method: p.payment_method }))
      : [{ amount: String(Math.abs(tx.rawAmount)), payment_method: tx.paymentMethod || 'cash' }];
    
    setRevenueSplitPayments(mappedPayments);
    setSelectedTx(null);
  };

  const handleDeleteTransaction = async (tx) => {
    if (!await confirmDialog('هل أنت متأكد من حذف هذه المعاملة؟')) return;
    try {
      const realId = tx.id.replace(/^(revenue-|expense-)/, '');
      if (tx.isRevenue) {
        await apiClient.delete(`/revenues/${realId}`);
      } else {
        await apiClient.delete(`/expenses/${realId}`);
      }
      setSelectedTx(null);
      loadData();
    } catch (e) {
      console.error('Failed to delete transaction:', e);
      toast.error(e.data?.message || 'فشل حذف المعاملة');
    }
  };

  const handleAddTransactionSubmit = async (e) => {
    e.preventDefault();
    const isRevenue = newType === 'إيراد';
    const isSalary = !isRevenue && newCategory === 'salary';
    const isFabrics = !isRevenue && newCategory === 'fabrics';
    if (isSavingTx) return;
    if (isFabrics) {
      if (!newMaterialName.trim() || !(parseFloat(newQuantity) > 0) || !(parseFloat(newUnitPrice) >= 0)) return;
    } else if ((!isSalary && !newDesc.trim()) || !newAmount.trim() || (isSalary && !newEmployeeId)) return;

    const amountVal = isFabrics ? parseFloat(newQuantity) * parseFloat(newUnitPrice) : parseFloat(newAmount);

    setIsSavingTx(true);
    try {
      if (isRevenue) {
        const validPayments = revenueSplitPayments.filter(p => parseFloat(p.amount) > 0);
        const totalRev = validPayments.length > 0
          ? validPayments.reduce((s, p) => s + parseFloat(p.amount), 0)
          : amountVal;
        
        const payload = {
          type: newCategory === 'shop' ? 'deposit' : newCategory === 'deliveries' ? 'balance' : 'other',
          amount: totalRev,
          payment_method: validPayments.length === 1 ? validPayments[0].payment_method : (validPayments.length > 1 ? 'multiple' : newPaymentMethod),
          payments: validPayments.length > 0 ? validPayments : [{ amount: totalRev, payment_method: newPaymentMethod }],
          payment_date: newDate,
          notes: newDesc,
          receipt_image: newReceiptImage
        };

        if (editingTxId && editingTxOriginalType === 'revenue') {
          await apiClient.put(`/revenues/${editingTxId}`, payload);
        } else {
          await apiClient.post('/revenues', payload);
        }
      } else {
        let backendCat = 'other';
        if (['operational', 'purchase', 'dress_purchase'].includes(newCategory)) backendCat = newCategory;else
        if (newCategory === 'utilities') backendCat = 'maintenance';else
        if (isSalary) backendCat = 'salary';else
        if (isFabrics) backendCat = 'fabrics';

        const employeeName = isSalary ? employees?.find((emp) => String(emp.id) === newEmployeeId)?.name : null;
        const payload = {
          category: backendCat,
          amount: amountVal,
          description: newDesc.trim() || `راتب - ${employeeName || ''}`,
          date: newDate,
          payment_method: newPaymentMethod,
          employee_id: isSalary ? newEmployeeId : null,
          receipt_image: newReceiptImage,
          ...(isFabrics && {
            material_name: newMaterialName.trim(),
            quantity: parseFloat(newQuantity),
            unit_price: parseFloat(newUnitPrice),
            description: newDesc.trim() || newMaterialName.trim()
          })
        };

        if (editingTxId && editingTxOriginalType === 'expense') {
          await apiClient.put(`/expenses/${editingTxId}`, payload);
        } else {
          await apiClient.post('/expenses', payload);
        }
      }

      loadData();
      setIsModalOpen(false);
      setEditingTxId(null);
      setEditingTxOriginalType(null);

      setNewDesc('');
      setNewType('مصروف');
      setNewCategory('other');
      setNewAmount('');
      setRevenueSplitPayments([{ amount: '', payment_method: 'cash' }]);
      setNewDate(new Date().toISOString().split('T')[0]);
      setNewPaymentMethod('cash');
      setNewReceiptImage(null);
      setNewEmployeeId('');
      setNewMaterialName('');
      setNewQuantity('');
      setNewUnitPrice('');
    } catch (e) {
      console.error('Failed to add transaction:', e);
      toast.error(e.data?.message || 'فشل حفظ المعاملة');
    } finally {
      setIsSavingTx(false);
    }
  };


  const handleReceiptUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewReceiptImage(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVaultReceiptUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setVaultReceipt(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVaultSubmit = async (e) => {
    e.preventDefault();
    if (!vaultAmount || parseFloat(vaultAmount) <= 0) {
      toast.error('يرجى إدخال مبلغ صحيح');
      return;
    }

    setIsSubmittingVault(true);
    try {
      if (vaultTab === 'transfer') {
        if (vaultFromMethod === vaultToMethod) {
          toast.error('لا يمكن التحويل لنفس وسيلة الدفع');
          setIsSubmittingVault(false);
          return;
        }
        await apiClient.post('/finance/transfer', {
          from_method: vaultFromMethod,
          to_method: vaultToMethod,
          amount: parseFloat(vaultAmount),
          date: vaultDate,
          notes: vaultNotes,
          receipt_image: vaultReceipt
        });
      } else if (vaultTab === 'deposit') {
        await apiClient.post('/finance/deposit', {
          payment_method: vaultToMethod,
          amount: parseFloat(vaultAmount),
          date: vaultDate,
          notes: vaultNotes,
          receipt_image: vaultReceipt
        });
      } else if (vaultTab === 'withdraw') {
        await apiClient.post('/finance/withdraw', {
          payment_method: vaultFromMethod,
          amount: parseFloat(vaultAmount),
          date: vaultDate,
          notes: vaultNotes,
          receipt_image: vaultReceipt
        });
      }

      await loadData();
      setIsVaultModalOpen(false);
      setVaultAmount('');
      setVaultNotes('');
      setVaultReceipt(null);
      setVaultDate(new Date().toISOString().split('T')[0]);
    } catch (err) {
      console.error('Failed vault operation:', err);
      toast.error(err.response?.data?.message || 'حدث خطأ أثناء تنفيذ العملية');
    } finally {
      setIsSubmittingVault(false);
    }
  };

  // Payment method totals (from /finance/payment-breakdown). The transactions tab cards follow its category/search filter.
  const vaultBreakdown = toBreakdownRows(vaultBalances);
  const paymentBreakdown = activeTab === 'all' && !debouncedSearch ? vaultBreakdown : toBreakdownRows(paymentBreakdownData);
  // "Total" card: computed by the backend over every method of the same filter
  const paymentTotalRaw = activeTab === 'all' && !debouncedSearch ? vaultTotal : paymentTotalData;
  const paymentTotalRow = paymentTotalRaw ? {
    key: '__total', label: 'الإجمالي', income: paymentTotalRaw.income, outcome: paymentTotalRaw.outcome,
    balance: paymentTotalRaw.income - paymentTotalRaw.outcome, count: paymentTotalRaw.count
  } : null;

  const openNewTransaction = (type) => {
    setIsModalOpen(true);
    setEditingTxId(null);
    setEditingTxOriginalType(null);
    setNewDesc('');
    setNewType(type);
    setNewCategory('other');
    setNewAmount('');
    setRevenueSplitPayments([{ amount: '', payment_method: 'cash' }]);
    setNewDate(new Date().toISOString().split('T')[0]);
    setNewPaymentMethod('cash');
    setNewReceiptImage(null);
    setNewEmployeeId('');
    setNewMaterialName('');
    setNewQuantity('');
    setNewUnitPrice('');
  };

  const openVaultModal = () => {
    setVaultTab('transfer');
    setVaultFromMethod('instapay');
    setVaultToMethod('cash');
    setVaultAmount('');
    setVaultNotes('');
    setVaultReceipt(null);
    setVaultDate(new Date().toISOString().split('T')[0]);
    setIsVaultModalOpen(true);
  };

  // Summary tab shortcuts into the transactions log (clearing other filters so the numbers match)
  const openVaultTransactions = (method) => {
    setActiveTab('all');
    setSearchQuery('');
    setDebouncedSearch('');
    setClassFilter('');
    setActivePaymentFilter(method);
    setPageTab('transactions');
  };

  const openUnclassified = () => {
    setActiveTab('all');
    setSearchQuery('');
    setDebouncedSearch('');
    setActivePaymentFilter(null);
    setClassFilter('unclassified');
    setPageTab('transactions');
  };

  const totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;

  const summaryCards = [
    { type: 'net_profit', label: 'الربح', hint: 'الإيرادات − المصروفات', value: money(totals.net_profit), icon: TrendingUp, colorClass: totals.net_profit >= 0 ? 'text-indigo-600' : 'text-rose-600', bgClass: totals.net_profit >= 0 ? 'bg-indigo-50' : 'bg-rose-50' },
    { type: 'net_revenue', label: 'الإيرادات', hint: 'بدون التأمينات والمناقلات', value: money(totals.net_revenue), icon: DollarSign, colorClass: 'text-emerald-600', bgClass: 'bg-emerald-50' },
    { type: 'net_expense', label: 'المصروفات', hint: 'تكاليف تشغيل المحل (بدون شراء الفساتين)', value: money(totals.net_expense), icon: TrendingDown, colorClass: 'text-rose-600', bgClass: 'bg-rose-50' },
    { type: 'capital_spending', label: 'شراء أصول (الفترة)', hint: 'فساتين وخامات — لا تُخصم من الربح', value: money(totals.capital_spending), icon: ShoppingBag, colorClass: 'text-violet-600', bgClass: 'bg-violet-50' },
    { type: 'net_cash_flow', label: 'صافي حركة الخزينة', hint: 'كل ما دخل − كل ما خرج', value: money(totals.net_cash_flow), icon: Wallet, colorClass: totals.net_cash_flow >= 0 ? 'text-teal-600' : 'text-rose-600', bgClass: totals.net_cash_flow >= 0 ? 'bg-teal-50' : 'bg-rose-50' },
    { type: 'total_assets', label: 'إجمالي الأصول (حالياً)', hint: 'فساتين + خامات + تحت التصنيع', value: money(totals.assets.total), icon: Building2, colorClass: 'text-sky-600', bgClass: 'bg-sky-50' },
    { type: 'payables', label: 'المستحق علينا (حالياً)', hint: 'موردين + فساتين + عمال', value: money(totals.payables.total), icon: Receipt, colorClass: 'text-orange-600', bgClass: 'bg-orange-50' },
    { type: 'held_insurances', label: 'التأمينات المحتجزة', hint: 'أمانات العرايس في الفترة', value: money(totals.held_insurances), icon: Shield, colorClass: 'text-amber-600', bgClass: 'bg-amber-50' },
  ];


  const cardsByType = Object.fromEntries(summaryCards.map((card) => [card.type, card]));

  const renderStatCard = (card) => {
    const Icon = card.icon;
    return (
      <button
        type="button"
        key={card.type}
        onClick={() => setSelectedStatModalType(card.type)}
        className="text-right bg-white rounded-2xl sm:rounded-3xl px-4 py-3 sm:p-5 border border-slate-150 hover:border-indigo-300 transition-all duration-300 cursor-pointer active:scale-98 group select-none"
        title="عرض التفاصيل">
        <div className="hidden sm:flex items-center justify-between mb-3">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.bgClass} ${card.colorClass}`}>
            <Icon size={17} />
          </div>
          <span className="text-[10px] font-black text-indigo-500 opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline">
            التفاصيل ←
          </span>
        </div>
        <div className={`text-lg sm:text-xl font-extrabold ${card.colorClass} break-words leading-tight`}>{card.value}</div>
        <div className="text-xs text-slate-700 font-extrabold mt-1.5">{card.label}</div>
        <div className="text-[11px] text-slate-400 font-bold mt-0.5">{card.hint}</div>
      </button>);
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-5 text-right pb-12" dir="rtl">

      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-shrink-0">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-800">المالية</h1>
        <div className="flex items-center gap-2">
          {pageTab === 'transactions' &&
          <button
            onClick={handleExportCSV}
            type="button"
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-2xl transition-all text-xs font-extrabold cursor-pointer"
            title="تصدير المعاملات المعروضة إلى ملف Excel">
            <FileSpreadsheet size={15} className="text-emerald-600" />
            <span className="hidden sm:inline">تصدير Excel</span>
          </button>
          }
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsNewMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={isNewMenuOpen}
              className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl transition-all text-xs font-extrabold cursor-pointer">
              <Plus size={16} />
              <span>جديد</span>
              <ChevronDown size={14} />
            </button>
            {isNewMenuOpen &&
            <>
              <div className="fixed inset-0 z-30" onClick={() => setIsNewMenuOpen(false)} />
              <div role="menu" className="absolute left-0 mt-2 w-52 bg-white border border-slate-100 rounded-2xl shadow-lg z-40 p-1.5">
                {[
                { label: 'إيراد', icon: TrendingUp, color: 'text-emerald-600', onClick: () => openNewTransaction('إيراد') },
                { label: 'مصروف', icon: TrendingDown, color: 'text-rose-600', onClick: () => openNewTransaction('مصروف') },
                { label: 'مناقلة / سحب / إيداع', icon: ArrowLeftRight, color: 'text-indigo-600', onClick: openVaultModal }].
                map((item) => {
                  const Icon = item.icon;
                  return (
                    <button key={item.label} type="button" role="menuitem"
                    onClick={() => {setIsNewMenuOpen(false);item.onClick();}}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer text-right">
                      <Icon size={15} className={item.color} />
                      {item.label}
                    </button>);
                })}
              </div>
            </>
            }
          </div>
        </div>
      </div>

      {/* Page sections */}
      <div role="tablist" className="flex gap-1 border-b border-slate-200 overflow-x-auto scrollbar-none -mx-1 px-1">
        {PAGE_TABS.map((tab) =>
        <button key={tab.id} type="button" role="tab" aria-selected={pageTab === tab.id}
        onClick={() => setPageTab(tab.id)}
        className={`px-3.5 sm:px-4 py-2.5 -mb-px border-b-2 text-xs sm:text-sm font-extrabold whitespace-nowrap transition-colors cursor-pointer ${
        pageTab === tab.id ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {tab.label}
          </button>
        )}
      </div>

      {/* Date Range Filter with Quick Presets (payables are as of today, so no range there) */}
      {pageTab !== 'payables' &&
      <div className="bg-white rounded-2xl border border-slate-100 p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 shadow-xs flex-shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 ml-1">
            <Filter size={15} className="text-indigo-500" />
            <span className="text-xs font-extrabold text-slate-700">فلتر الفترة:</span>
          </div>

          {/* Quick Presets: اليوم / هذا الشهر / آخر 3 أشهر / الكل / مخصص */}
          <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-xl border border-slate-100 flex-wrap">
            {[
              { id: 'all', label: 'الكل' },
              { id: 'today', label: 'اليوم' },
              { id: 'this_month', label: 'هذا الشهر' },
              { id: 'last_3_months', label: 'آخر 3 أشهر' },
              { id: 'custom', label: 'مخصص 📅' }
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectDatePreset(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                  datePreset === p.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right side: Manual Date Inputs (Only when Custom is selected) + Transactions count */}
        <div className="flex items-center gap-2 flex-wrap">
          {datePreset === 'custom' && (
            <div className="flex items-center gap-2 flex-wrap animate-fade-in">
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                <label className="text-[10px] font-extrabold text-slate-400">من</label>
                <input
                  type="date"
                  value={filterStart}
                  onChange={(e) => {
                    setFilterStart(e.target.value);
                  }}
                  className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-slate-700 font-mono"
                />
              </div>
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                <label className="text-[10px] font-extrabold text-slate-400">إلى</label>
                <input
                  type="date"
                  value={filterEnd}
                  onChange={(e) => {
                    setFilterEnd(e.target.value);
                  }}
                  className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-slate-700 font-mono"
                />
              </div>
              {(filterStart || filterEnd) && (
                <button
                  type="button"
                  onClick={() => handleSelectDatePreset('all')}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-extrabold bg-rose-50 text-rose-500 border border-rose-100 rounded-xl hover:bg-rose-100/60 transition-all cursor-pointer"
                >
                  <X size={12} /> مسح
                </button>
              )}
            </div>
          )}
          {pageTab === 'transactions' &&
          <span className="text-[10px] font-extrabold text-indigo-500 bg-indigo-50 px-2.5 py-1.5 rounded-xl border border-indigo-100">
            {totalCount} معاملة
          </span>
          }
        </div>
      </div>
      }

      {pageTab === 'summary' &&
      <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {['net_revenue', 'net_expense', 'net_profit'].map((t) => renderStatCard(cardsByType[t]))}
          </div>

          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <Wallet size={15} className="text-indigo-500" />
              <h2 className="text-xs font-extrabold text-slate-700">الخزائن (حركة الفترة)</h2>
            </div>
            <div className="bg-white rounded-2xl border border-slate-100 divide-y divide-slate-100">
              {vaultBreakdown.map((pm) => {
                const Icon = pmIcons[pm.key] || Wallet;
                return (
                  <button key={pm.key} type="button" onClick={() => openVaultTransactions(pm.key)}
                  title="عرض معاملات هذه الخزنة"
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer text-right">
                    <span className="flex items-center gap-2.5 text-xs font-extrabold text-slate-700">
                      <Icon size={15} className="text-indigo-500" />
                      {pm.label}
                      <span className="text-[10px] font-bold text-slate-400">{pm.count} معاملة</span>
                    </span>
                    <span className={`text-sm font-black ${pm.balance >= 0 ? 'text-slate-800' : 'text-rose-600'}`}>{money(pm.balance)}</span>
                  </button>);
              })}
              <button type="button" onClick={() => setSelectedStatModalType('net_cash_flow')}
              title="عرض تفاصيل حركة الخزينة"
              className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-slate-50/60 hover:bg-slate-100 transition-colors cursor-pointer rounded-b-2xl text-right">
                <span className="text-xs font-extrabold text-slate-800">صافي حركة الخزينة</span>
                <span className={`text-sm font-black ${totals.net_cash_flow >= 0 ? 'text-teal-600' : 'text-rose-600'}`}>{money(totals.net_cash_flow)}</span>
              </button>
            </div>
          </div>

          {totals.unclassified_purchases.count > 0 &&
        <button type="button" onClick={openUnclassified}
        className="w-full flex items-center justify-between gap-3 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-2xl px-4 py-3 text-right cursor-pointer transition-colors">
              <span className="flex items-center gap-2 text-xs font-extrabold text-amber-800">
                <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
                {totals.unclassified_purchases.count} مصروف قديم يحتاج تصنيف ({money(totals.unclassified_purchases.total)})
              </span>
              <span className="text-xs font-extrabold text-amber-700 whitespace-nowrap">راجعها ←</span>
            </button>
        }
        </>
      }

      {pageTab === 'transactions' &&
      <>
      {/* Payment Method Breakdown */}
      {paymentBreakdown.length > 0 &&
      <div className="flex-shrink-0">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Wallet size={15} className="text-indigo-500" />
              <h2 className="text-xs font-extrabold text-slate-700">تفصيل وسائل الدفع</h2>
              <span className="text-[9px] font-bold text-slate-400 hidden sm:inline">— اضغط لعرض معاملات وسيلة بعينها</span>
              {(activeTab !== 'all' || debouncedSearch) &&
              <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-lg">
                  {[activeTab !== 'all' && categoryLabels[activeTab], debouncedSearch && `بحث: ${debouncedSearch}`].filter(Boolean).join(' · ')}
                </span>
              }
            </div>
          </div>
          {paymentTotalRow &&
          <div className="mb-2.5 sm:mb-3 flex items-center justify-between gap-3 p-3 sm:p-4 rounded-2xl border border-indigo-100 bg-indigo-50/60">
              <div>
                <p className="text-[10px] font-extrabold text-indigo-600 mb-1">{paymentTotalRow.label}</p>
                <p className={`text-base sm:text-lg font-black ${paymentTotalRow.balance >= 0 ? 'text-slate-800' : 'text-rose-600'}`}>
                  {paymentTotalRow.balance.toLocaleString()} ج.م
                </p>
              </div>
              <div className="text-left text-[10px] font-bold space-y-0.5">
                <p className="text-emerald-600">+{paymentTotalRow.income.toLocaleString()}</p>
                {paymentTotalRow.outcome > 0 && <p className="text-rose-500">-{paymentTotalRow.outcome.toLocaleString()}</p>}
                <p className="text-slate-400">{paymentTotalRow.count} معاملة</p>
              </div>
            </div>
          }
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
            {paymentBreakdown.map((pm) => {
            const Icon = pmIcons[pm.key] || Wallet;
            const isActive = activePaymentFilter === pm.key;
            return (
              <button key={pm.key} onClick={() => setActivePaymentFilter(isActive ? null : pm.key)}
              className={`text-right p-3 sm:p-4 rounded-2xl border transition-all duration-300 cursor-pointer w-full ${
              isActive ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-600/20' :
              'bg-white border-slate-100 hover:border-indigo-200 hover:shadow-sm'}`}>
                  <div className="flex items-center justify-between mb-2">
                    <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center ${isActive ? 'bg-white/20' : 'bg-slate-50'}`}>
                      <Icon size={14} className={isActive ? 'text-white' : 'text-indigo-500'} />
                    </div>
                    {isActive && <X size={13} className="text-white/70" />}
                  </div>
                  <p className={`text-[10px] font-extrabold mb-1 ${isActive ? 'text-white/80' : 'text-slate-500'}`}>{pm.label}</p>
                  <p className={`text-xs sm:text-sm font-black ${isActive ? 'text-white' : pm.balance >= 0 ? 'text-slate-800' : 'text-rose-600'}`}>
                    {pm.balance.toLocaleString()} ج.م
                  </p>
                  <div className={`text-[9px] font-bold mt-1 flex items-center justify-between gap-1 ${isActive ? 'text-white/70' : 'text-slate-400'}`}>
                    <span className={isActive ? 'text-white/90' : 'text-emerald-600'}>+{pm.income.toLocaleString()}</span>
                    {pm.outcome > 0 && <span className={isActive ? 'text-white/90' : 'text-rose-500'}>-{pm.outcome.toLocaleString()}</span>}
                  </div>
                  <p className={`text-[8.5px] mt-1 font-bold ${isActive ? 'text-white/60' : 'text-slate-400'}`}>{pm.count} معاملة</p>
                </button>);

          })}
          </div>
          {activePaymentFilter &&
        <div className="mt-2 flex items-center gap-2">
              <span className="text-[10px] font-extrabold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100">
                عرض: {paymentMethodLabels[activePaymentFilter] || activePaymentFilter} ({totalCount} معاملة)
              </span>
              <button onClick={() => setActivePaymentFilter(null)} className="text-[10px] font-bold text-slate-400 hover:text-slate-600 underline cursor-pointer">
                عرض الكل
              </button>
            </div>
        }
        </div>
      }

      {totals.unclassified_purchases.count > 0 &&
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-2xl p-3.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-extrabold text-amber-800">
                {totals.unclassified_purchases.count} مصروف قديم من نوع "مشتريات" ({money(totals.unclassified_purchases.total)}) يحتاج تصنيف
              </p>
              <p className="text-[11px] font-bold text-amber-700 mt-0.5">
                غير محسوبة في الربح لحد ما تحدد كل واحد: شراء فستان (أصل) ولا مصروف تشغيلي. افتح المعاملة واضغط تعديل.
              </p>
            </div>
          </div>
          <button
          type="button"
          onClick={() => {setActiveTab('all');setClassFilter(classFilter === 'unclassified' ? '' : 'unclassified');}}
          className="px-3.5 py-2 bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-extrabold cursor-pointer whitespace-nowrap">
            {classFilter === 'unclassified' ? 'عرض كل المعاملات' : 'عرض المصروفات غير المصنفة'}
          </button>
        </div>
      }

      {/* Section Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-none flex-shrink-0 -mx-1 px-1">
        {[
        { id: 'all', label: 'الكل' },
        { id: 'deliveries', label: 'تسليمات' },
        { id: 'bookings', label: 'حجوزات جديدة' },
        { id: 'salaries', label: 'الرواتب' },
        { id: 'operational', label: 'المشتريات' },
        { id: 'utilities', label: 'المرافق والخدمات' },
        { id: 'transfers', label: 'مناقلات وسحب وإيداع 🔄' },
        { id: 'manufacturing', label: 'التصنيع والموردين' },
        { id: 'fabrics', label: 'خامات وأقمشة' },
        { id: 'other', label: 'مصروفات أخرى' }].
        map((tab) =>
        <button key={tab.id} onClick={() => setActiveTab(tab.id)}
        className={`px-3.5 py-2 rounded-xl sm:rounded-2xl text-[11px] sm:text-xs font-bold transition-all duration-300 cursor-pointer whitespace-nowrap ${
        activeTab === tab.id ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/15' :
        'bg-white border border-slate-100 text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}>
            {tab.label}
          </button>
        )}
      </div>

      {/* Transaction Log Table & Mobile Cards */}
      <div className="bg-white rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.015)] border border-slate-50 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
          <div>
            <h3 className="text-xs font-extrabold text-slate-800">
              {activePaymentFilter ? `معاملات ${paymentMethodLabels[activePaymentFilter] || activePaymentFilter}` :
              activeTab === 'all' ? 'سجل كافة المعاملات المالية' : `سجل: ${categoryLabels[activeTab]}`}
            </h3>
            <p className="text-[10px] font-bold text-slate-400 mt-0.5">
              إجمالي نتائج البحث: {totalCount} قيد (حد أقصى 20 معاملة بالصفحة)
            </p>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              placeholder="بحث بالوصف، المبلغ، وسيلة الدفع..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
            <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {totalCount === 0 ? (
          <div className="p-8 text-center text-xs font-bold text-slate-400">
            {isLoadingTransactions ? 'جاري تحميل المعاملات...' :
            transactionsError ? <span className="text-rose-500">تعذر تحميل المعاملات، يرجى المحاولة مرة أخرى.</span> :
            'لا توجد قيود مالية مطابقة للبحث أو الفلتر المحدد.'}
          </div>
        ) : (
          <>
            {/* Mobile Cards View (Visible on screens < md) */}
            <div className="block md:hidden p-3 space-y-2.5">
              {transactions.map((t) => (
                <div
                  key={t.id}
                  onClick={() => setSelectedTx(t)}
                  className="bg-slate-50/70 border border-slate-100 rounded-2xl p-3.5 flex flex-col gap-2 active:bg-indigo-50/30 transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      {t.receiptImage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const url = t.receiptImage.startsWith('http') || t.receiptImage.startsWith('data:')
                              ? t.receiptImage
                              : `${import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:8000'}/storage/${t.receiptImage.replace(/^(storage\/|public\/)/, '')}`;
                            setPreviewReceiptUrl(url);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md text-[9px] font-extrabold transition-all cursor-pointer flex-shrink-0"
                          title="معاينة إيصال الدفع"
                        >
                          <Paperclip size={10} className="text-indigo-600" />
                          <span>إيصال</span>
                        </button>
                      )}
                      {t.billImage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewReceiptUrl(t.billImage);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md text-[9px] font-extrabold transition-all cursor-pointer flex-shrink-0"
                          title="معاينة الفاتورة الإجمالية للحجز"
                        >
                          <FileText size={10} className="text-amber-600" />
                          <span>فاتورة</span>
                        </button>
                      )}
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-800 leading-snug line-clamp-2">{t.desc}</span>
                        {t.clientName && <span className="text-[10px] font-extrabold text-indigo-600 block truncate">العروس: {t.clientName}</span>}
                        {t.dressNames && <span className="text-[10px] font-bold text-slate-500 block truncate">الفستان: {t.dressNames}</span>}
                      </div>
                    </div>
                    <span className={`text-xs font-extrabold whitespace-nowrap ${t.isRevenue && t.rawAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {t.amount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 bg-white border border-slate-150 rounded-md font-extrabold text-slate-600">
                        {categoryLabels[t.category] || '-'}
                      </span>
                      <span>{paymentMethodLabels[t.paymentMethod] || 'نقدي'}</span>
                    </div>
                    <span className="font-mono">{t.date}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (Visible on screens >= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50/50 border-b border-slate-100/70">
                    <th className="px-5 py-4 text-xs font-extrabold text-slate-400">الوصف</th>
                    <th className="px-5 py-4 text-xs font-extrabold text-slate-400">التصنيف</th>
                    <th className="px-5 py-4 text-xs font-extrabold text-slate-400">وسيلة الدفع</th>
                    <th className="px-5 py-4 text-xs font-extrabold text-slate-400">المبلغ</th>
                    <th className="px-5 py-4 text-xs font-extrabold text-slate-400">التاريخ</th>
                    <th className="px-5 py-4 text-xs text-left"><SlidersHorizontal size={13} className="text-slate-400 inline" /></th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTx(t)}
                      className="border-b border-slate-50 last:border-0 hover:bg-indigo-50/20 transition-all duration-200 cursor-pointer"
                    >
                      <td className="px-5 py-3.5 text-xs font-bold text-slate-800 max-w-[260px]">
                        <div className="flex items-center gap-1.5">
                          {t.receiptImage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const url = t.receiptImage.startsWith('http') || t.receiptImage.startsWith('data:')
                                  ? t.receiptImage
                                  : `${import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:8000'}/storage/${t.receiptImage.replace(/^(storage\/|public\/)/, '')}`;
                                setPreviewReceiptUrl(url);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md text-[9px] font-extrabold transition-all cursor-pointer shadow-2xs flex-shrink-0"
                              title="معاينة إيصال الدفع"
                            >
                              <Paperclip size={10} className="text-indigo-600" />
                              <span>إيصال</span>
                            </button>
                          )}
                          {t.billImage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewReceiptUrl(t.billImage);
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md text-[9px] font-extrabold transition-all cursor-pointer shadow-2xs flex-shrink-0"
                              title="معاينة الفاتورة الإجمالية للحجز"
                            >
                              <FileText size={10} className="text-amber-600" />
                              <span>فاتورة</span>
                            </button>
                          )}
                          <div className="min-w-0">
                            <span className="truncate block">{t.desc}</span>
                            {t.clientName && <span className="text-[10px] font-extrabold text-indigo-600 block truncate">العروس: {t.clientName}</span>}
                            {t.dressNames && <span className="text-[10px] font-bold text-slate-500 block truncate">الفستان: {t.dressNames}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="px-2 py-0.5 bg-slate-50 border border-slate-100 rounded-lg text-[9px] font-extrabold text-slate-650">
                          {categoryLabels[t.category] || '-'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 font-semibold whitespace-nowrap">
                        {paymentMethodLabels[t.paymentMethod] || 'نقدي'}
                      </td>
                      <td className={`px-5 py-3.5 text-xs font-extrabold whitespace-nowrap ${t.isRevenue && t.rawAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {t.amount}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 font-semibold whitespace-nowrap">{t.date}</td>
                      <td className="px-5 py-3.5 text-left">
                        <ChevronRight size={14} className="text-slate-300 inline-block" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls Footer */}
            {totalCount > 0 && (
              <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-extrabold text-slate-500">
                <div>
                  عرض {startIndex + 1} - {Math.min(startIndex + ITEMS_PER_PAGE, totalCount)} من إجمالي {totalCount} قيد
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5 dir-rtl">
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer flex items-center gap-1"
                    >
                      <ChevronRight size={14} />
                      <span>السابق</span>
                    </button>

                    <div className="flex items-center gap-1 px-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter((page) => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)
                        .map((page, idx, arr) => {
                          const prevPage = arr[idx - 1];
                          const isGap = prevPage && page - prevPage > 1;

                          return (
                            <React.Fragment key={page}>
                              {isGap && <span className="text-slate-300 text-xs px-1">...</span>}
                              <button
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={`w-7 h-7 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center ${
                                  currentPage === page
                                    ? 'bg-indigo-600 text-white shadow-sm'
                                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {page}
                              </button>
                            </React.Fragment>
                          );
                        })}
                    </div>

                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer flex items-center gap-1"
                    >
                      <span>التالي</span>
                      <ChevronLeft size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
        </>
      }

      {pageTab === 'assets' &&
      <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {['total_assets', 'capital_spending', 'held_insurances'].map((t) => renderStatCard(cardsByType[t]))}
          </div>
          <DressPurchasesSection onChanged={loadData} />
        </>
      }

      {pageTab === 'payables' &&
      <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {renderStatCard(cardsByType.payables)}
          </div>
          <SupplierBalancesCard />
        </>
      }

      {/* Transaction details popup */}
      {selectedTx &&
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in text-slate-700">
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-lg border border-slate-100 overflow-hidden flex flex-col max-h-[85vh] text-right">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/50">
              <h3 className="text-sm font-extrabold text-slate-800">بيانات المعاملة المالية بالتفصيل</h3>
              <button
              onClick={() => setSelectedTx(null)}
              className="p-1 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors cursor-pointer">
              
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-grow scrollbar-thin">
              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100 text-xs font-semibold text-slate-700">
                <div className="col-span-2">
                  <span className="text-[10px] font-extrabold text-slate-400 block">وصف العملية</span>
                  <span className="text-xs font-bold text-slate-700 mt-1 block">{selectedTx.desc}</span>
                </div>
                {selectedTx.clientName && (
                  <div className="col-span-2">
                    <span className="text-[10px] font-extrabold text-slate-400 block">العروس</span>
                    <span className="text-xs font-bold text-indigo-700 mt-1 block">{selectedTx.clientName}</span>
                  </div>
                )}
                {selectedTx.materialName && (
                  <div className="col-span-2">
                    <span className="text-[10px] font-extrabold text-slate-400 block">الخامة</span>
                    <span className="text-xs font-bold text-slate-700 mt-1 block">
                      {selectedTx.materialName} — {selectedTx.quantity?.toLocaleString()} × {selectedTx.unitPrice?.toLocaleString()} ج.م
                    </span>
                  </div>
                )}
                {selectedTx.dressNames && (
                  <div className="col-span-2">
                    <span className="text-[10px] font-extrabold text-slate-400 block">الفستان</span>
                    <span className="text-xs font-bold text-slate-700 mt-1 block">{selectedTx.dressNames}</span>
                  </div>
                )}
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 block">نوع المعاملة</span>
                  <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-lg border w-fit block mt-1 ${
                selectedTx.isRevenue && selectedTx.rawAmount >= 0 ? 'text-emerald-600 bg-emerald-50 border-emerald-100' : 'text-rose-600 bg-rose-50 border-rose-100'}`
                }>
                    {selectedTx.type}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 block">التصنيف</span>
                  <span className="text-xs font-bold text-slate-600 mt-1 block">
                    {categoryLabels[selectedTx.category] || categoryLabels['other']}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 block">تاريخ العملية</span>
                  <span className="text-xs font-semibold text-slate-600 mt-1 block">{selectedTx.date}</span>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 block">طريقة الدفع</span>
                  <span className="text-xs font-extrabold text-indigo-600 mt-1 block">
                    {paymentMethodLabels[selectedTx.paymentMethod || 'cash'] || 'نقدي (كاش)'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 block">المبلغ</span>
                  <span className={`text-xs font-extrabold mt-1 block ${selectedTx.isRevenue && selectedTx.rawAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {selectedTx.amount}
                  </span>
                </div>
              </div>
              {/* Receipt photo preview if available */}
              <div className="space-y-2">
                <span className="text-xs font-extrabold text-slate-600 block">إيصال الدفع المرفق للمعاملة</span>
                {selectedTx.receiptImage ?
              <div className="border border-slate-100 rounded-3xl overflow-hidden shadow-sm max-h-[300px] flex items-center justify-center bg-slate-50 relative group">
                    <img
                  src={selectedTx.receiptImage.startsWith('http') || selectedTx.receiptImage.startsWith('data:') ?
                  selectedTx.receiptImage :
                  `${import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:8000'}/storage/${selectedTx.receiptImage.replace(/^(storage\/|public\/)/, '')}`}
                  alt="إيصال الدفع المعاملة"
                  className="w-full h-full object-contain max-h-[280px]" />
                
                    <a
                  href={selectedTx.receiptImage}
                  download={`tx-receipt-${selectedTx.id}.png`}
                  className="absolute bottom-3 right-3 bg-black/70 hover:bg-black/90 text-white px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1 transition-all">
                  
                      <FileText size={12} /> تحميل إيصال المعاملة
                    </a>
                  </div> :

              <div className="border border-dashed border-slate-200 rounded-3xl p-8 text-center text-slate-400 flex flex-col items-center justify-center gap-2 bg-slate-50/50">
                    <ImageIcon size={28} className="text-slate-300" />
                    <span className="text-xs font-bold">لا يوجد إيصال دفع مرفق</span>
                    <span className="text-[10px]">المعاملة تمت نقداً (كاش) أو لم يتم رفع إيصال رقمي لها بعد.</span>
                  </div>
              }
              </div>
              {selectedTx.billImage &&
              <div className="space-y-2">
                  <span className="text-xs font-extrabold text-slate-600 block">الفاتورة الإجمالية للحجز</span>
                  <div className="border border-slate-100 rounded-3xl overflow-hidden shadow-sm max-h-[300px] flex items-center justify-center bg-slate-50 relative">
                    <a href={selectedTx.billImage} target="_blank" rel="noreferrer" title="فتح الفاتورة بالحجم الكامل">
                      <img
                    src={selectedTx.billImage}
                    alt="الفاتورة الإجمالية للحجز"
                    className="w-full h-full object-contain max-h-[280px]" />
                    </a>
                    <a
                  href={selectedTx.billImage}
                  download={`booking-bill-${selectedTx.id}.png`}
                  className="absolute bottom-3 right-3 bg-black/70 hover:bg-black/90 text-white px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1 transition-all">
                      <FileText size={12} /> تحميل الفاتورة
                    </a>
                  </div>
                </div>
              }
            </div>

            <div className="p-5 border-t border-slate-100 bg-slate-50/50 flex justify-between items-center">
              <div className="flex gap-2">
                <button
                  onClick={() => handleOpenEditModal(selectedTx)}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-2xl text-xs font-bold transition-all cursor-pointer"
                >
                  تعديل
                </button>
                <button
                  onClick={() => handleDeleteTransaction(selectedTx)}
                  className="px-4 py-2 bg-rose-100 hover:bg-rose-200 text-rose-600 rounded-2xl text-xs font-bold transition-all cursor-pointer"
                >
                  حذف
                </button>
              </div>
              <button
              onClick={() => setSelectedTx(null)}
              className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer">
              
                إغلاق
              </button>
            </div>
          </div>
        </div>
      }

      {/* Add Manual Transaction Modal */}
      {isModalOpen &&
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in text-slate-700">
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-lg border border-slate-100 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/50">
              <h3 className="text-sm font-extrabold text-slate-800">
                {editingTxId ? 'تعديل المعاملة المالية' : 'إضافة معاملة مالية جديدة'}
              </h3>
              <button
              onClick={() => {
                setIsModalOpen(false);
                setEditingTxId(null);
                setEditingTxOriginalType(null);
              }}
              className="p-1 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors cursor-pointer">
              
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleAddTransactionSubmit} className="p-6 space-y-4 overflow-y-auto flex-grow text-right scrollbar-thin">
              {/* Description */}
              <div className="space-y-1">
                <label className="text-xs font-extrabold text-slate-600">الوصف المعاملة{['salary', 'fabrics'].includes(newCategory) && newType !== 'إيراد' && ' (اختياري)'}</label>
                <input
                type="text"
                required={!(['salary', 'fabrics'].includes(newCategory) && newType !== 'إيراد')}
                placeholder={newType === 'إيراد' ? 'مثال: فاتورة صيانة المحل أو دفعة مبيعات' :
                newCategory === 'salary' ? 'مثال: راتب شهر 3/2025 (يُكتب تلقائياً لو تُرك فارغاً)' :
                newCategory === 'fabrics' ? 'مثال: اسم المورد أو ملاحظات (يُكتب اسم الخامة لو تُرك فارغاً)' :
                'مثال: فاتورة صيانة المحل أو دفعة مبيعات'}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700" />
              
              </div>

              {/* Type and Category */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600">نوع المعاملة</label>
                  <select
                  value={newType}
                  onChange={(e) => {
                    setNewType(e.target.value);
                    if (e.target.value === 'إيراد' && ['salary', 'fabrics'].includes(newCategory)) setNewCategory('other');
                  }}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700">
                  
                    <option value="مصروف">مصروف (سحب/تكلفة)</option>
                    <option value="إيراد">إيراد (مقبوضات)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600">قسم / تصنيف المعاملة</label>
                  <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700">
                  
                    {/* An old unclassified purchase is classified here: a dress purchase (asset) or an operating expense */}
                    {['purchase', 'dress_purchase'].includes(newCategory) && editingTxOriginalType === 'expense' &&
                    <>
                        {newCategory === 'purchase' && <option value="purchase">مشتريات قديمة — اختر التصنيف</option>}
                        <option value="dress_purchase">شراء فستان (أصل — لا يُخصم من الربح)</option>
                      </>
                    }
                    {newType === 'إيراد' && <option value="shop">حجوزات جديدة (عربون)</option>}
                    {newType === 'إيراد' && <option value="deliveries">تسليمات (باقي الحجز)</option>}
                    <option value="operational">المشتريات (مصروف تشغيلي)</option>
                    <option value="utilities">المرافق والخدمات</option>
                    {newType !== 'إيراد' && <option value="salary">رواتب موظفين</option>}
                    {newType !== 'إيراد' && <option value="fabrics">خامات وأقمشة</option>}
                    <option value="other">مصروفات أخرى</option>
                  </select>
                </div>
              </div>

              {/* Employee (salary expenses) */}
              {newType !== 'إيراد' && newCategory === 'salary' &&
              <div className="space-y-1">
                  <label htmlFor="finance-salary-employee" className="text-xs font-extrabold text-slate-600">الموظف</label>
                  <select
                  id="finance-salary-employee"
                  required
                  disabled={!employees}
                  value={newEmployeeId}
                  onChange={(e) => setNewEmployeeId(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700 disabled:opacity-60">
                  
                    <option value="">{employees ? 'اختر الموظف' : 'جاري تحميل الموظفين...'}</option>
                    {(employees || []).map((emp) =>
                  <option key={emp.id} value={String(emp.id)}>{emp.name}</option>
                  )}
                  </select>
                </div>
              }

              {/* Amount & Payment Method for Revenue vs Expense */}
              {newType === 'إيراد' ? (
                <div className="space-y-3">
                  <MultiPaymentMethodInput
                    payments={revenueSplitPayments}
                    onChange={(updated) => {
                      setRevenueSplitPayments(updated);
                      const total = updated.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
                      setNewAmount(total > 0 ? total.toString() : '');
                    }}
                    label="طرق ومبالغ الإيراد"
                    required
                  />
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">التاريخ</label>
                    <input
                      type="date"
                      required
                      value={newDate}
                      onChange={(e) => setNewDate(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                    />
                  </div>
                </div>
              ) : (
                <>
                  {newCategory === 'fabrics' &&
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <label htmlFor="finance-material-name" className="text-xs font-extrabold text-slate-600">اسم الخامة / القماش</label>
                      <input
                        id="finance-material-name"
                        type="text"
                        required
                        maxLength={255}
                        placeholder="مثال: تول فرنساوي"
                        value={newMaterialName}
                        onChange={(e) => setNewMaterialName(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label htmlFor="finance-material-qty" className="text-xs font-extrabold text-slate-600">الكمية</label>
                        <input
                          id="finance-material-qty"
                          type="number"
                          required
                          min="0.01"
                          step="0.01"
                          placeholder="مثال: 10"
                          value={newQuantity}
                          onChange={(e) => setNewQuantity(e.target.value)}
                          className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="finance-material-price" className="text-xs font-extrabold text-slate-600">سعر الوحدة (ج.م)</label>
                        <input
                          id="finance-material-price"
                          type="number"
                          required
                          min="0"
                          step="0.01"
                          placeholder="مثال: 50"
                          value={newUnitPrice}
                          onChange={(e) => setNewUnitPrice(e.target.value)}
                          className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                        />
                      </div>
                    </div>
                  </div>
                  }

                  <div className="grid grid-cols-2 gap-4">
                    {newCategory === 'fabrics' ?
                    <div className="space-y-1">
                      <span className="text-xs font-extrabold text-slate-600 block">الإجمالي (ج.م)</span>
                      <div className="w-full px-4 py-2.5 bg-indigo-50/60 border border-indigo-100 rounded-2xl text-xs font-extrabold text-indigo-700">
                        {(Math.round((parseFloat(newQuantity) || 0) * (parseFloat(newUnitPrice) || 0) * 100) / 100).toLocaleString()} ج.م
                      </div>
                    </div> :
                    <div className="space-y-1">
                      <label className="text-xs font-extrabold text-slate-600">{newCategory === 'salary' ? 'الراتب (ج.م)' : 'المبلغ (ج.م)'}</label>
                      <input
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        placeholder="مثال: 500"
                        value={newAmount}
                        onChange={(e) => setNewAmount(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                      />
                    </div>
                    }

                    <div className="space-y-1">
                      <label className="text-xs font-extrabold text-slate-600">{newCategory === 'salary' ? 'تاريخ الراتب' : 'التاريخ'}</label>
                      <input
                        type="date"
                        required
                        value={newDate}
                        onChange={(e) => setNewDate(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">طريقة السداد / الدفع</label>
                    <select
                      value={newPaymentMethod}
                      onChange={(e) => setNewPaymentMethod(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-700"
                    >
                      <option value="credit_card">فيزا / كارت</option>
                      <option value="instapay">إنستاباي (InstaPay)</option>
                      <option value="vodafone_cash">فودافون كاش</option>
                      <option value="bank_transfer">تحويل بنكي</option>
                      <option value="cash">نقدي (كاش)</option>
                    </select>
                  </div>
                </>
              )}

              {/* Upload Receipt */}
              <div className="space-y-2">
                <label className="text-xs font-extrabold text-slate-600 block">إرفاق صورة الإيصال (اختياري)</label>
                <div className="flex items-center gap-3">
                  <input
                  type="file"
                  accept="image/*"
                  onChange={handleReceiptUpload}
                  className="hidden"
                  id="finance-file-input" />
                
                  <label
                  htmlFor="finance-file-input"
                  className="flex-grow px-4 py-2.5 bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-xs font-bold text-indigo-600 hover:bg-indigo-50/50 cursor-pointer flex items-center justify-center gap-1.5 transition-all">
                  
                    <CreditCard size={14} />
                    <span>{newReceiptImage ? 'تغيير صورة الإيصال المرفقة' : 'رفع إيصال'}</span>
                  </label>
                  {newReceiptImage &&
                <button
                  type="button"
                  onClick={() => setNewReceiptImage(null)}
                  className="p-2.5 bg-rose-50 border border-rose-100 text-rose-500 rounded-2xl hover:bg-rose-100/60 transition-all cursor-pointer">
                  
                      <X size={14} />
                    </button>
                }
                </div>
                {newReceiptImage &&
              <div className="border border-slate-100 rounded-2xl overflow-hidden max-h-[120px] flex items-center justify-center bg-slate-50">
                    <img src={newReceiptImage} alt="معاينة الإيصال" className="w-full h-full object-contain max-h-[110px]" />
                  </div>
              }
              </div>

              {/* Actions */}
              <div className="flex items-center gap-3 pt-4 border-t border-slate-100 bg-white sticky bottom-0">
                <button
                type="submit"
                disabled={isSavingTx}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer text-center shadow-sm">
                
                  {isSavingTx ? 'جاري الحفظ...' : 'حفظ المعاملة'}
                </button>
                <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all cursor-pointer text-center">
                
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      }

      {/* Vault Operations Modal (Transfer, Deposit, Withdraw) */}
      {isVaultModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in text-slate-700">
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-lg border border-slate-100 overflow-hidden flex flex-col max-h-[90vh] text-right">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <ArrowLeftRight size={18} className="text-indigo-600" />
                <h3 className="text-sm font-extrabold text-slate-800">إدارة حركة الخزائن والمحافظ</h3>
              </div>
              <button
                onClick={() => setIsVaultModalOpen(false)}
                className="p-1 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex border-b border-slate-100 bg-slate-50/30 p-2 gap-1.5">
              <button
                type="button"
                onClick={() => setVaultTab('transfer')}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  vaultTab === 'transfer'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ArrowLeftRight size={13} />
                <span>تحويل بين الخزائن</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultTab('deposit')}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  vaultTab === 'deposit'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Plus size={13} />
                <span>إيداع رصيد</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultTab('withdraw')}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  vaultTab === 'withdraw'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <TrendingDown size={13} />
                <span>سحب رصيد</span>
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleVaultSubmit} className="p-6 space-y-4 overflow-y-auto flex-grow text-right scrollbar-thin">
              {/* Transfer Fields */}
              {vaultTab === 'transfer' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">من وسيلة (المصدر)</label>
                    <select
                      value={vaultFromMethod}
                      onChange={(e) => {
                        setVaultFromMethod(e.target.value);
                        if (e.target.value === vaultToMethod) {
                          const other = paymentMethodKeys.find((k) => k !== e.target.value);
                          if (other) setVaultToMethod(other);
                        }
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    >
                      {paymentMethodKeys.map((k) => (
                        <option key={k} value={k}>{paymentMethodLabels[k] || k}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">إلى وسيلة (الوجهة)</label>
                    <select
                      value={vaultToMethod}
                      onChange={(e) => setVaultToMethod(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    >
                      {paymentMethodKeys.filter((k) => k !== vaultFromMethod).map((k) => (
                        <option key={k} value={k}>{paymentMethodLabels[k] || k}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Deposit Field */}
              {vaultTab === 'deposit' && (
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600 block">إلى وسيلة الدفع / الخزينة المستفيدة</label>
                  <select
                    value={vaultToMethod}
                    onChange={(e) => setVaultToMethod(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-700"
                  >
                    {paymentMethodKeys.map((k) => (
                      <option key={k} value={k}>{paymentMethodLabels[k] || k}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Withdraw Field */}
              {vaultTab === 'withdraw' && (
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600 block">من وسيلة الدفع / الخزينة المسحوب منها</label>
                  <select
                    value={vaultFromMethod}
                    onChange={(e) => setVaultFromMethod(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 text-slate-700"
                  >
                    {paymentMethodKeys.map((k) => (
                      <option key={k} value={k}>{paymentMethodLabels[k] || k}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Amount & Date */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600 block">المبلغ (ج.م)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    placeholder="مثال: 5000"
                    value={vaultAmount}
                    onChange={(e) => setVaultAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-black text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600 block">التاريخ</label>
                  <input
                    type="date"
                    required
                    value={vaultDate}
                    onChange={(e) => setVaultDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              {/* Notes / Description */}
              <div className="space-y-1">
                <label className="text-xs font-extrabold text-slate-600 block">البيان / ملاحظات العملية</label>
                <input
                  type="text"
                  placeholder={
                    vaultTab === 'transfer' ? 'مثال: تحويل سيولة لتغطية مصاريف الأسبوع' :
                    vaultTab === 'deposit' ? 'مثال: تغذية حساب إنستاباي برصيد إضافي' :
                    'مثال: مسحوبات أرباح المالك'
                  }
                  value={vaultNotes}
                  onChange={(e) => setVaultNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {/* Upload Receipt */}
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-slate-600 block">إرفاق إيصال / سكرين شوت (اختياري)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleVaultReceiptUpload}
                    className="hidden"
                    id="vault-receipt-input"
                  />
                  <label
                    htmlFor="vault-receipt-input"
                    className="flex-grow px-3 py-2 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-xs font-bold text-indigo-600 hover:bg-indigo-50/50 cursor-pointer flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Paperclip size={13} />
                    <span>{vaultReceipt ? 'تغيير صورة الإيصال المرفقة' : 'رفع إيصال التحويل'}</span>
                  </label>
                  {vaultReceipt && (
                    <button
                      type="button"
                      onClick={() => setVaultReceipt(null)}
                      className="p-2 bg-rose-50 border border-rose-100 text-rose-500 rounded-xl hover:bg-rose-100/60 transition-all cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Informative Notice */}
              <div className="bg-indigo-50/70 border border-indigo-150 p-2.5 rounded-xl text-[10px] text-indigo-800 font-bold leading-relaxed">
                {vaultTab === 'transfer' && 'ℹ️ التحويل الداخلي بين الخزائن يغير أرصدة وسائل الدفع فوراً دون التأثير على أرباح الأتيليه التشغيلية.'}
                {vaultTab === 'deposit' && 'ℹ️ الإيداع يضيف رصيداً جديداً للخزينة المحددة تحت بند "إيداع رصيد".'}
                {vaultTab === 'withdraw' && 'ℹ️ السحب يخصم المبلغ من الخزينة المحددة ويصنفه كـ "مسحوبات رصيد".'}
              </div>

              {/* Buttons */}
              <div className="flex gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={isSubmittingVault}
                  className={`flex-1 py-2.5 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-md disabled:opacity-50 ${
                    vaultTab === 'transfer' ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20' :
                    vaultTab === 'deposit' ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20' :
                    'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
                  }`}
                >
                  {isSubmittingVault ? 'جاري الحفظ...' :
                   vaultTab === 'transfer' ? 'تأكيد التحويل بين الخزائن 🔄' :
                   vaultTab === 'deposit' ? 'تأكيد الإيداع في الخزينة 📥' :
                   'تأكيد السحب من الخزينة 📤'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsVaultModalOpen(false)}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Receipt Lightbox Preview Modal */}
      {previewReceiptUrl && (
        <div
          onClick={() => setPreviewReceiptUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in text-slate-700 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-lg border border-slate-100 overflow-hidden flex flex-col max-h-[90vh] text-right cursor-default"
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <Paperclip size={16} className="text-indigo-600" />
                <h3 className="text-sm font-extrabold text-slate-800">معاينة إيصال الدفع</h3>
              </div>
              <button
                onClick={() => setPreviewReceiptUrl(null)}
                className="p-1 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-slate-900/5 max-h-[70vh] overflow-auto">
              <img
                src={previewReceiptUrl}
                alt="إيصال الدفع"
                className="max-w-full max-h-[65vh] object-contain rounded-xl shadow-md border border-slate-200 bg-white"
              />
            </div>
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <a
                href={previewReceiptUrl}
                download={`receipt_${Date.now()}.png`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              >
                <Download size={14} />
                <span>تحميل الإيصال</span>
              </a>
              <button
                onClick={() => setPreviewReceiptUrl(null)}
                className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-extrabold transition-all cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stats Breakdown Details Modal (Requirement 7) */}
      <FinanceStatsDetailModal
        isOpen={Boolean(selectedStatModalType)}
        onClose={() => setSelectedStatModalType(null)}
        statType={selectedStatModalType}
        totals={totals}
        transactions={statModalTransactions}
        dresses={dressesForStatModal}
      />
    </div>
  );
}