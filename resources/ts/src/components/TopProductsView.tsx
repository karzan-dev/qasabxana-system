import { Fragment, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, LoaderCircle, Search, Trophy } from 'lucide-react';
import { apiRequest } from '../api';
import { useApp } from '../context/AppContext';

type Amount = number | string;
type TopProduct = {
  id: number; barcode: string; name_ku: string; category: string | null; unit: string | null;
  quantity: Amount; purchase_price: Amount; selling_price: Amount;
  sold_quantity: Amount; sales_revenue: Amount; gross_profit: Amount;
};
type Page<T> = { rows: { data: T[]; last_page: number; total: number } };

// "Since the start" is a fixed wide range, so a wrong clock on the shop PC cannot cut off recent sales.
// It must end before 2038: MySQL TIMESTAMP matches nothing beyond that.
const PERIODS = [
  { label: 'thisWeek', query: 'range=week' },
  { label: 'thisMonth', query: 'range=month' },
  { label: 'sinceStart', query: 'range=custom&start_date=2020-01-01&end_date=2037-12-31' },
] as const;

/** Every product sold in the period, most sold first. */
async function loadSoldProducts(periodQuery: string): Promise<TopProduct[]> {
  const sold: TopProduct[] = [];
  for (let page = 1; ; page++) {
    const { rows } = (await apiRequest<Page<TopProduct>>(`/api/reports?report=products&${periodQuery}&sort_by=sold_quantity&sort_direction=desc&per_page=100&page=${page}`)).data;
    const withSales = rows.data.filter(product => Number(product.sold_quantity) > 0);
    sold.push(...withSales);
    if (withSales.length < rows.data.length || page >= rows.last_page) return sold;
  }
}

function ProductDetails({ product, periodQuery, totalRevenue }: { product: TopProduct; periodQuery: string; totalRevenue: number }) {
  const { t, formatCurrency } = useApp();
  const [sales, setSales] = useState<{ count: string; last: string }>({ count: '…', last: '…' });

  useEffect(() => {
    let cancelled = false;
    apiRequest<Page<{ created_at: string }>>(`/api/reports?report=sales&${periodQuery}&product_id=${product.id}&per_page=1`)
      .then(({ data: { rows } }) => {
        const last = rows.data[0];
        if (!cancelled) setSales({ count: String(rows.total), last: last ? new Date(last.created_at).toLocaleString() : '—' });
      })
      .catch(() => { if (!cancelled) setSales({ count: '—', last: '—' }); });
    return () => { cancelled = true; };
  }, [product.id, periodQuery]);

  const revenue = Number(product.sales_revenue);
  const percent = (part: number, whole: number) => `${whole > 0 ? ((part / whole) * 100).toFixed(1) : '0'}%`;
  const details: [string, string][] = [
    ['invoiceCount', sales.count],
    ['lastSold', sales.last],
    ['grossProfit', formatCurrency(product.gross_profit)],
    ['profitMargin', percent(Number(product.gross_profit), revenue)],
    ['salesShare', percent(revenue, totalRevenue)],
    ['currentStock', `${Number(product.quantity).toLocaleString('en-US')} ${product.unit ?? ''}`],
    ['sellingPrice', formatCurrency(product.selling_price)],
    ['purchasePrice', formatCurrency(product.purchase_price)],
    ['category', product.category ?? '—'],
    ['barcode', product.barcode],
  ];

  return (
    <dl className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {details.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[11px] text-slate-500 dark:text-slate-400">{t(label)}</dt>
          <dd className="mt-0.5 break-words text-xs font-bold text-slate-900 dark:text-white"><bdi>{value}</bdi></dd>
        </div>
      ))}
    </dl>
  );
}

export function TopProductsView() {
  const { t, formatCurrency, getLocalizedName, refreshTrigger } = useApp();
  const [period, setPeriod] = useState<typeof PERIODS[number]>(PERIODS[0]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState<string | null>(null); // null: not picked, follows today
  const [products, setProducts] = useState<TopProduct[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  // A picked date overrides the period buttons; one side left empty means "no limit" on that side.
  // Iraq time, not the PC's: the shop PC has had a wrong time zone.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Baghdad' });
  const toDate = to ?? today;
  const custom = from !== '' || to !== null;
  const [start, end] = [from || '2020-01-01', toDate || '2037-12-31'].sort();
  const periodQuery = custom ? `range=custom&start_date=${start}&end_date=${end}` : period.query;

  useEffect(() => {
    let cancelled = false;
    setProducts(null);
    setError('');
    loadSoldProducts(periodQuery)
      .then(sold => { if (!cancelled) setProducts(sold); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : t('error')); });
    return () => { cancelled = true; };
  }, [periodQuery, refreshTrigger, t]);

  const highest = Number(products?.[0]?.sold_quantity ?? 0);
  const totalRevenue = (products ?? []).reduce((sum, product) => sum + Number(product.sales_revenue), 0);
  const term = search.trim().toLowerCase();
  // Rank first, then search, so a found product keeps its real place in the list.
  const visible = (products ?? []).map((product, index) => ({ product, rank: index + 1 }))
    .filter(({ product }) => product.name_ku.toLowerCase().includes(term) || product.barcode.includes(term));

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <Trophy className="size-5 text-rose-700 dark:text-rose-400" aria-hidden="true" /> {t('top-products')}
        </h1>
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {PERIODS.map(item => (
            <button key={item.label} type="button" aria-pressed={!custom && period === item} onClick={() => { setPeriod(item); setFrom(''); setTo(null); }} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${!custom && period === item ? 'bg-white text-rose-800 shadow-xs dark:bg-slate-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>
              {t(item.label)}
            </button>
          ))}
        </div>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        {([['fromDate', from, setFrom], ['toDate', toDate, setTo]] as const).map(([label, value, setValue]) => (
          <label key={label} className="min-w-36 flex-1 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:flex-none">{t(label)}
            <input type="date" value={value} onChange={event => setValue(event.target.value)} className={`mt-1 block h-11 w-full rounded-lg border bg-white px-3 text-sm dark:bg-slate-950 dark:text-white ${custom && value ? 'border-rose-600' : 'border-slate-300 dark:border-slate-700'}`} />
          </label>
        ))}
        <div className="flex min-w-60 flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:border-rose-600 dark:border-slate-700 dark:bg-slate-950">
          <Search className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label={t('search')} placeholder={`${t('productName')} / ${t('barcode')}`} style={{ boxShadow: 'none' }} className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none dark:text-white" />
          {products && <span className="shrink-0 text-xs text-slate-500">{visible.length} {t('product')}</span>}
        </div>
      </div>

      {error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"><AlertTriangle className="size-4 shrink-0" /> {error}</div>}
      {!products && !error && <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500"><LoaderCircle className="size-4 animate-spin" /> {t('loading')}</div>}
      {products && visible.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">{t('reportNoData')}</p>}
      {visible.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-xs sm:text-sm">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <th className="p-3 text-start">{t('product')}</th>
              <th className="p-3 text-end">{t('quantitySold')}</th>
              <th className="p-3 text-end">{t('sales')}</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map(({ product, rank }) => {
                const open = openId === product.id;
                return (
                  <Fragment key={product.id}>
                    <tr>
                      <td className="p-3 font-semibold text-slate-900 dark:text-white">
                        <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : product.id)} className="flex w-full items-center justify-between gap-2 text-start hover:text-rose-700 dark:hover:text-rose-400">
                          <span><span className="me-2 font-bold text-slate-400">{rank}</span>{getLocalizedName(product)}</span>
                          <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>
                        <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                          <div className="h-full rounded-full bg-rose-700" style={{ width: `${(Number(product.sold_quantity) / highest) * 100}%` }} />
                        </div>
                      </td>
                      <td className="whitespace-nowrap p-3 text-end font-bold text-rose-700 dark:text-rose-400"><bdi>{Number(product.sold_quantity).toLocaleString('en-US')}</bdi> {product.unit}</td>
                      <td className="whitespace-nowrap p-3 text-end text-slate-700 dark:text-slate-300">{formatCurrency(product.sales_revenue)}</td>
                    </tr>
                    {open && <tr className="bg-slate-50 dark:bg-slate-950"><td colSpan={3} className="p-4"><ProductDetails product={product} periodQuery={periodQuery} totalRevenue={totalRevenue} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
