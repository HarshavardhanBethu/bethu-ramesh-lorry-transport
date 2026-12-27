import React, { useEffect, useState, useCallback } from 'react';
import { Plus, BookOpen, Banknote, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, todayISO } from '../lib/format';
import { useI18n } from '../i18n';
import { DemoTag, EmptyState, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';

export const CustomersPage: React.FC = () => {
  const { t } = useI18n();
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [ledger, setLedger] = useState<any>(null);
  const [payOpen, setPayOpen] = useState<any>(null);

  const [form, setForm] = useState({
    customerName: '',
    companyName: '',
    contactNumber: '',
    email: '',
    address: '',
    gstNumber: '',
  });
  const [payForm, setPayForm] = useState({
    tripId: '',
    paymentDate: todayISO(),
    paymentType: 'partial',
    amount: '',
    paymentMethod: 'bank_transfer',
    referenceNumber: '',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequest(`/api/customers${qs}`);
      setCustomers(res.customers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    load();
  }, [load]);

  const openLedger = async (id: number) => {
    try {
      const res = await apiRequest(`/api/customers/${id}/ledger`);
      setLedger(res);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/customers', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setAddOpen(false);
      setForm({ customerName: '', companyName: '', contactNumber: '', email: '', address: '', gstNumber: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOpen) return;
    try {
      await apiRequest('/api/customers/payments', {
        method: 'POST',
        body: JSON.stringify({
          customerId: payOpen.id,
          tripId: payForm.tripId ? Number(payForm.tripId) : null,
          paymentDate: payForm.paymentDate,
          paymentType: payForm.paymentType,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          referenceNumber: payForm.referenceNumber || null,
          notes: payForm.notes || null,
        }),
      });
      setPayOpen(null);
      setPayForm({ ...payForm, amount: '', tripId: '', referenceNumber: '', notes: '' });
      load();
      if (ledger?.customer?.id === payOpen.id) openLedger(payOpen.id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navCustomers')}
        subtitle="Customer database, GST numbers, trip history, ledger & advance/partial/full payment tracking."
        actions={
          <button type="button" onClick={() => setAddOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> {t('addCustomer')}
          </button>
        }
      />

      <ErrorAlert message={error} />

      <div className="card p-3">
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="text" className="input pl-9" placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <LoadingState message={t('loading')} />
      ) : customers.length === 0 ? (
        <div className="card"><EmptyState message={t('noData')} /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {customers.map((c) => (
            <div key={c.id} className="card p-4 space-y-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">{c.customer_name}</h3>
                  {c.is_demo && <DemoTag />}
                </div>
                <p className="text-xs font-medium text-slate-600">{c.company_name || '-'}</p>
                <p className="text-xs text-slate-500 mt-1">{c.contact_number || '-'} {c.gst_number ? `• GST: ${c.gst_number}` : ''}</p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-xl p-2.5 text-xs">
                <div>
                  <p className="text-slate-500">Business</p>
                  <p className="font-bold text-slate-900 mt-0.5">{formatINR(c.total_business)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Trips</p>
                  <p className="font-bold text-slate-900 mt-0.5">{c.total_trips}</p>
                </div>
                <div>
                  <p className="text-orange-600">Pending</p>
                  <p className="font-bold text-orange-700 mt-0.5">{formatINR(c.outstanding_payments)}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => openLedger(c.id)} className="btn-secondary flex-1 py-1.5 text-xs">
                  <BookOpen className="h-3.5 w-3.5" /> {t('viewLedger')}
                </button>
                <button type="button" onClick={() => { openLedger(c.id); setPayOpen(c); }} className="btn-blue flex-1 py-1.5 text-xs">
                  <Banknote className="h-3.5 w-3.5" /> Payment
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={t('addCustomer')} size="md">
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('customerName')}</label>
              <input type="text" required className="input" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('companyName')}</label>
              <input type="text" className="input" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
            </div>
            <div>
              <label className="label">Phone</label>
              <input type="text" className="input" value={form.contactNumber} onChange={(e) => setForm({ ...form, contactNumber: e.target.value })} />
            </div>
            <div>
              <label className="label">GST Number</label>
              <input type="text" className="input" value={form.gstNumber} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Address</label>
            <input type="text" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setAddOpen(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(ledger) && !payOpen} onClose={() => setLedger(null)} title={`Ledger — ${ledger?.customer?.customer_name || ''}`} size="lg">
        {ledger && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-500">{ledger.customer.company_name} • {ledger.customer.contact_number}</p>
              <button type="button" className="btn-primary py-1.5 text-xs" onClick={() => setPayOpen(ledger.customer)}>
                + {t('recordCustomerPayment')}
              </button>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase text-slate-600 mb-2">Trip History</h4>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Trip ID</th>
                      <th className="px-3 py-2 text-left">Date</th>
                      <th className="px-3 py-2 text-left">Route</th>
                      <th className="px-3 py-2 text-right">Freight</th>
                      <th className="px-3 py-2 text-right">Advance</th>
                      <th className="px-3 py-2 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledger.trips.map((tr: any) => (
                      <tr key={tr.id}>
                        <td className="px-3 py-2 font-mono font-bold">{tr.trip_code}</td>
                        <td className="px-3 py-2">{formatDate(tr.trip_date)}</td>
                        <td className="px-3 py-2">{tr.loading_location} → {tr.unloading_location}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatINR(tr.freight_amount)}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">{formatINR(tr.advance_amount)}</td>
                        <td className="px-3 py-2 text-right font-bold text-orange-700">{formatINR(tr.remaining_payment)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase text-slate-600 mb-2">Recorded Payments</h4>
              {ledger.payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payments logged yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {ledger.payments.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2 text-xs">
                      <span>{formatDate(p.payment_date)} • <strong className="uppercase">{p.payment_type}</strong> ({p.payment_method}) {p.trip_code ? `• ${p.trip_code}` : ''}</span>
                      <span className="font-bold text-emerald-700">{formatINR(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(payOpen)} onClose={() => setPayOpen(null)} title={`${t('recordCustomerPayment')} — ${payOpen?.customer_name || ''}`} size="sm">
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div>
            <label className="label">{t('date')}</label>
            <input type="date" required className="input" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Type</label>
              <select className="input" value={payForm.paymentType} onChange={(e) => setPayForm({ ...payForm, paymentType: e.target.value })}>
                <option value="advance">Advance</option>
                <option value="partial">Partial</option>
                <option value="full">Full</option>
              </select>
            </div>
            <div>
              <label className="label">{t('amount')} (₹)</label>
              <input type="number" step="0.01" required className="input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Link Trip (auto-reduces balance)</label>
            <select className="input" value={payForm.tripId} onChange={(e) => setPayForm({ ...payForm, tripId: e.target.value })}>
              <option value="">— General Account —</option>
              {(ledger?.trips || []).map((tr: any) => (
                <option key={tr.id} value={tr.id}>{tr.trip_code} (Due: {formatINR(tr.remaining_payment)})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Method</label>
              <select className="input" value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label className="label">Ref #</label>
              <input type="text" className="input" value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setPayOpen(null)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
