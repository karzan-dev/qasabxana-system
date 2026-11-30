import { useState, type FormEvent, type ReactNode } from 'react';
import { Save, Settings } from 'lucide-react';
import { apiRequest, jsonBody } from '../api';
import { useApp } from '../context/AppContext';
import type { AppSettings } from '../types';
import { NumericInput } from './NumericInput';
import { ScaleConfigurationFields, ScaleSettingsTools } from './ScaleSettings';

const groups = {
  store: ['store_name', 'store_name_en', 'store_name_ar', 'store_phone', 'store_address', 'currency', 'default_language'],
  receipt: ['invoice_prefix', 'receipt_footer', 'receipt_width', 'receipt_after_sale'],
  stock: ['low_stock_threshold', 'allow_negative_stock'],
  expiry: ['expiry_alerts_enabled', 'expiry_alerts_expired', 'expiry_alerts_bell', 'expiry_alerts_dashboard', 'expiry_warning_days', 'expiry_urgent_days'],
  scale: ['scale_enabled', 'scale_mode', 'scale_port', 'scale_baud_rate', 'weight_decimals', 'scale_label_enabled', 'scale_label_prefixes', 'scale_label_plu_length', 'scale_label_value_length', 'scale_label_value_type', 'scale_label_value_decimals', 'scale_label_formats', 'scale_unitless_unit', 'scale_data_bits', 'scale_parity', 'scale_stop_bits'],
} as const satisfies Record<string, readonly (keyof AppSettings)[]>;

type Group = keyof typeof groups;
const inputClass = 'mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal dark:border-slate-700 dark:bg-slate-950 dark:text-white';

function SettingsSection({ title, description, busy, disabled, onSave, children }: {
  title: string;
  description?: string;
  busy: boolean;
  disabled: boolean;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
}) {
  const { t } = useApp();
  return (
    <form aria-label={title} onSubmit={onSave} className="min-w-0 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2>
        {description && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>}
      </div>
      <fieldset disabled={disabled} className="grid min-w-0 gap-4 p-4 sm:grid-cols-2">{children}</fieldset>
      <div className="flex justify-end border-t border-slate-200 px-4 py-3 dark:border-slate-800">
        <button type="submit" disabled={disabled} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-rose-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60 sm:w-auto">
          <Save className="size-4" aria-hidden="true" />{busy ? t('loading') : t('save')}
        </button>
      </div>
    </form>
  );
}

export function SettingsView() {
  const { t, settings, updateSettings, showToast, theme, setTheme, language, setLanguage, user } = useApp();
  const admin = user?.role === 'ADMIN';
  const canManage = admin || !!user?.permissions?.includes('settings.manage');
  const [draft, setDraft] = useState<Partial<AppSettings>>({});
  const [saving, setSaving] = useState<Group | null>(null);
  const [draftTheme, setDraftTheme] = useState<typeof theme | null>(null);
  const [draftLanguage, setDraftLanguage] = useState<typeof language | null>(null);
  const form = { ...settings, ...draft };

  const setField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setDraft(current => ({ ...current, [key]: value }));
  };

  const saveGroup = (group: Group) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || saving) return;
    setSaving(group);
    const keys: readonly (keyof AppSettings)[] = groups[group];
    const submitted = Object.fromEntries(keys.map(key => [key, form[key]]));
    try {
      const result = await apiRequest<AppSettings>('/api/settings', { method: 'POST', body: jsonBody(submitted) });
      updateSettings(result.data);
      setDraft(current => {
        const next = { ...current };
        for (const key of keys) {
          if (current[key] === submitted[key]) delete next[key];
        }
        return next;
      });
      showToast(t('saved'), 'success');
    } catch (error) {
      showToast(t(error instanceof Error ? error.message : 'error'), 'error');
    } finally {
      setSaving(null);
    }
  };

  const section = (group: Group) => ({ busy: saving === group, disabled: !canManage || saving === group, onSave: saveGroup(group) });
  const yesNo = [['1', t('yes')], ['0', t('no')]] as const;
  const languages = [['ku', 'کوردی'], ['en', 'English'], ['ar', 'العربية']] as const;
  const field = (label: string, control: ReactNode) => <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-300">{t(label)}{control}</label>;
  const textField = (key: keyof AppSettings, label: string, placeholder?: string, type = 'text') =>
    field(label, <input className={inputClass} type={type} value={form[key] ?? ''} placeholder={placeholder} onChange={event => setField(key, event.target.value)} />);
  const select = (value: string, options: readonly (readonly [string, string])[], change: (value: string) => void) =>
    <select className={inputClass} value={value} onChange={event => change(event.target.value)}>
      {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>;

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2"><Settings className="size-5 text-rose-700" aria-hidden="true" /><h1 className="text-xl font-bold text-slate-900 dark:text-white">{t('settings')}</h1></div>
      <SettingsSection title={t('storeInformation')} {...section('store')}>
        {textField('store_name', 'storeName', 'My Butcher Shop')}
        {textField('store_name_en', 'storeNameEn', 'My Butcher Shop')}
        {textField('store_name_ar', 'storeNameAr', 'مجزري')}
        {textField('store_phone', 'phone', '+964 750 000 0000', 'tel')}
        {textField('store_address', 'address')}
        {textField('currency', 'currency', 'IQD')}
        {field('defaultLanguage', select(form.default_language, languages, value => setField('default_language', value)))}
      </SettingsSection>
      <SettingsSection title={t('receiptSettingsSection')} {...section('receipt')}>
        {textField('invoice_prefix', 'invoicePrefix', 'INV')}
        {textField('receipt_footer', 'receiptFooter', t('receiptThankYou'))}
        {field('receiptWidth', select(form.receipt_width ?? '80mm', [['58mm', '58mm'], ['80mm', '80mm'], ['a4', 'A4']], value => setField('receipt_width', value)))}
        {field('receiptAfterSale', select(form.receipt_after_sale ?? 'preview', [['preview', t('receiptPreviewMode')], ['print', t('receiptPrintMode')], ['hidden', t('receiptHiddenMode')]], value => {
          if (value === 'preview' || value === 'print' || value === 'hidden') setField('receipt_after_sale', value);
        }))}
      </SettingsSection>
      <SettingsSection title={t('inventorySettingsSection')} {...section('stock')}>
        {field('lowStockThreshold', <NumericInput min="0" className={inputClass} value={form.low_stock_threshold ?? ''} onValueChange={value => setField('low_stock_threshold', value)} />)}
        {field('allowNegativeStock', select(form.allow_negative_stock, yesNo, value => setField('allow_negative_stock', value)))}
      </SettingsSection>
      <SettingsSection title={t('expiryAlerts')} description={t('expiryAlertsDescription')} {...section('expiry')}>
        {([
          ['expiry_alerts_enabled', 'expiryAlertsEnabled'],
          ['expiry_alerts_expired', 'expiryExpiredEnabled'],
          ['expiry_alerts_bell', 'expiryBellEnabled'],
          ['expiry_alerts_dashboard', 'expiryDashboardEnabled'],
        ] as const).map(([key, label]) => <div key={key}>{field(label, select(form[key], yesNo, value => setField(key, value)))}</div>)}
        {field('expiryWarningDays', select(form.expiry_warning_days, [3, 7, 15, 30].map(days => [String(days), String(days) + ' ' + t('days')]), value => {
          setDraft(current => ({ ...current, expiry_warning_days: value,
            expiry_urgent_days: String(Math.min(Number(form.expiry_urgent_days), Number(value))) }));
        }))}
        {field('expiryUrgentDays', select(form.expiry_urgent_days, [1, 3, 7, 15, 30].filter(days => days <= Number(form.expiry_warning_days))
          .map(days => [String(days), String(days) + ' ' + t('days')]), value => setField('expiry_urgent_days', value)))}
      </SettingsSection>
      <SettingsSection title={t('scaleBarcodeSettings')} {...section('scale')}>
        {field('scaleEnabled', select(form.scale_enabled ?? '0', yesNo, value => setField('scale_enabled', value)))}
        {field('scaleMode', select(form.scale_mode ?? 'manual', [['manual', t('useManual')], ['web_serial', t('useWebSerial')]], value => setField('scale_mode', value)))}
        {textField('scale_port', 'scalePort', 'COM3')}
        {field('scaleBaudRate', select(form.scale_baud_rate ?? '9600', [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(rate => [String(rate), String(rate)]), value => setField('scale_baud_rate', value)))}
        {field('weightDecimals', select(form.weight_decimals ?? '3', [['2', '2'], ['3', '3']], value => setField('weight_decimals', value)))}
        <p className="text-[11px] leading-relaxed text-slate-500 sm:col-span-2 dark:text-slate-400">{t('scalePortNote')} {t('scaleBrowserNote')}</p>
        {canManage && <ScaleConfigurationFields form={form} setField={setField} />}
      </SettingsSection>
      <SettingsSection title={t('appearanceSettingsSection')} busy={false} disabled={false} onSave={event => {
        event.preventDefault();
        if (draftTheme) setTheme(draftTheme);
        if (draftLanguage) setLanguage(draftLanguage);
        setDraftTheme(null);
        setDraftLanguage(null);
        showToast(t('saved'), 'success');
      }}>
        {field('theme', select(draftTheme ?? theme, [['light', t('light')], ['dark', t('dark')]], value => setDraftTheme(value === 'dark' ? 'dark' : 'light')))}
        {field('language', select(draftLanguage ?? language, languages, value => {
          if (value === 'ku' || value === 'en' || value === 'ar') setDraftLanguage(value);
        }))}
      </SettingsSection>
      {canManage && <ScaleSettingsTools admin={admin} />}
    </section>
  );
}
