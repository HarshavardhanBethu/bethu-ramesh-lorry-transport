import React, { useEffect, useState, useCallback } from 'react';
import { Truck, UserCheck, Plus, Pencil } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatINR, formatNumber } from '../lib/format';
import { useI18n } from '../i18n';
import type { Driver, Vehicle } from '../types';
import { Badge, DemoTag, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';

export const FleetPage: React.FC = () => {
  const { t } = useI18n();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [vModal, setVModal] = useState(false);
  const [dModal, setDModal] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [editDForm, setEditDForm] = useState({
    fullName: '',
    username: '',
    phone: '',
    licenseNumber: '',
    assignedVehicleId: '',
    defaultMonthlySalary: '0',
    resetPassword: '',
  });

  const openEditDriver = (d: Driver) => {
    setEditingDriver(d);
    setEditDForm({
      fullName: d.full_name || '',
      username: d.username || '',
      phone: d.phone || '',
      licenseNumber: d.license_number || '',
      assignedVehicleId: d.assigned_vehicle_id ? String(d.assigned_vehicle_id) : '',
      defaultMonthlySalary: String(d.default_monthly_salary || 0),
      resetPassword: '',
    });
  };

  const handleEditDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDriver) return;
    setError(null);
    try {
      await apiRequest(`/api/vehicles/drivers/${editingDriver.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editDForm.fullName.trim(),
          username: editDForm.username.trim(),
          phone: editDForm.phone.trim() || null,
          licenseNumber: editDForm.licenseNumber.trim() || null,
          assignedVehicleId: editDForm.assignedVehicleId ? Number(editDForm.assignedVehicleId) : null,
          defaultMonthlySalary: Number(editDForm.defaultMonthlySalary || 0),
          ...(editDForm.resetPassword ? { resetPassword: editDForm.resetPassword } : {}),
        }),
      });
      setEditingDriver(null);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const [vForm, setVForm] = useState({
    registrationNumber: '',
    label: '',
    makeModel: '',
    capacityTons: '25',
    manufactureYear: '2024',
    currentOdometer: '0',
    monthlyEmiPrincipal: '0',
    monthlyDepreciation: '0',
  });

  const [dForm, setDForm] = useState({
    username: '',
    password: '',
    fullName: '',
    phone: '',
    licenseNumber: '',
    assignedVehicleId: '',
    defaultMonthlySalary: '20000',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, dRes] = await Promise.all([
        apiRequest('/api/vehicles'),
        apiRequest('/api/vehicles/drivers'),
      ]);
      setVehicles(vRes.vehicles || []);
      setDrivers(dRes.drivers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          ...vForm,
          capacityTons: Number(vForm.capacityTons),
          manufactureYear: Number(vForm.manufactureYear),
          currentOdometer: Number(vForm.currentOdometer),
          monthlyEmiPrincipal: Number(vForm.monthlyEmiPrincipal),
          monthlyDepreciation: Number(vForm.monthlyDepreciation),
        }),
      });
      setVModal(false);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/vehicles/drivers', {
        method: 'POST',
        body: JSON.stringify({
          ...dForm,
          assignedVehicleId: dForm.assignedVehicleId ? Number(dForm.assignedVehicleId) : null,
          defaultMonthlySalary: Number(dForm.defaultMonthlySalary),
        }),
      });
      setDModal(false);
      setDForm({ username: '', password: '', fullName: '', phone: '', licenseNumber: '', assignedVehicleId: '', defaultMonthlySalary: '20000' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('navFleet')}
        subtitle="Manage registered lorries and drivers — scalable to add more vehicles & driver accounts anytime."
        actions={
          <>
            <button type="button" onClick={() => setVModal(true)} className="btn-blue">
              <Plus className="h-4 w-4" /> Add Lorry
            </button>
            <button type="button" onClick={() => setDModal(true)} className="btn-primary">
              <Plus className="h-4 w-4" /> Add Driver
            </button>
          </>
        }
      />

      <ErrorAlert message={error} />

      {loading ? <LoadingState message={t('loading')} /> : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {vehicles.map((v) => (
              <div key={v.id} className="card p-5 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-xl bg-navy-900 text-brand-orange flex items-center justify-center">
                      <Truck className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-extrabold text-navy-900">{v.registration_number}</h3>
                        {v.is_demo && <DemoTag />}
                      </div>
                      <p className="text-xs text-slate-500">{v.label} • {v.make_model || ''} ({v.manufacture_year || '-'})</p>
                    </div>
                  </div>
                  <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">{v.status}</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-xl p-3 text-xs">
                  <div>
                    <p className="text-slate-500">Assigned Driver</p>
                    <p className="font-bold text-slate-900 mt-0.5">{v.driver_name || 'Unassigned'}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Odometer</p>
                    <p className="font-bold text-slate-900 mt-0.5">{formatNumber(v.current_odometer)} km</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Trips Done</p>
                    <p className="font-bold text-slate-900 mt-0.5">{v.completed_trips || 0} / {v.total_trips || 0}</p>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 flex justify-between">
                  <span>EMI Principal/mo: {formatINR(v.monthly_emi_principal)}</span>
                  <span>Depreciation/mo: {formatINR(v.monthly_depreciation)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-brand-blue" />
              <h3 className="text-sm font-bold text-slate-900">Registered Drivers</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Code</th>
                    <th className="px-4 py-2.5 text-left">Driver Name</th>
                    <th className="px-4 py-2.5 text-left">Login Username</th>
                    <th className="px-4 py-2.5 text-left">Assigned Lorry</th>
                    <th className="px-4 py-2.5 text-left">License</th>
                    <th className="px-4 py-2.5 text-right">Monthly Salary</th>
                    <th className="px-4 py-2.5 text-left">{t('status')}</th>
                    <th className="px-4 py-2.5 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {drivers.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold">{d.driver_code}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{d.full_name} <span className="text-slate-400 font-normal">({d.phone || '-'})</span></td>
                      <td className="px-4 py-2.5 font-mono">{d.username}</td>
                      <td className="px-4 py-2.5 font-bold text-brand-orange">{d.vehicle_reg || 'Unassigned'}</td>
                      <td className="px-4 py-2.5 font-mono">{d.license_number || '-'}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatINR(d.default_monthly_salary)}</td>
                      <td className="px-4 py-2.5"><Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">{d.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => openEditDriver(d)} className="btn-secondary py-1 px-2.5 text-xs">
                          <Pencil className="h-3.5 w-3.5" /> {t('edit')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Modal open={vModal} onClose={() => setVModal(false)} title="Add New Lorry" size="md">
        <form onSubmit={handleAddVehicle} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Registration #</label><input required className="input" placeholder="TS01AB1234" value={vForm.registrationNumber} onChange={(e) => setVForm({ ...vForm, registrationNumber: e.target.value })} /></div>
            <div><label className="label">Label</label><input required className="input" placeholder="Lorry 3" value={vForm.label} onChange={(e) => setVForm({ ...vForm, label: e.target.value })} /></div>
            <div><label className="label">Make / Model</label><input className="input" value={vForm.makeModel} onChange={(e) => setVForm({ ...vForm, makeModel: e.target.value })} /></div>
            <div><label className="label">Capacity (Tons)</label><input type="number" className="input" value={vForm.capacityTons} onChange={(e) => setVForm({ ...vForm, capacityTons: e.target.value })} /></div>
            <div><label className="label">EMI Principal / mo</label><input type="number" className="input" value={vForm.monthlyEmiPrincipal} onChange={(e) => setVForm({ ...vForm, monthlyEmiPrincipal: e.target.value })} /></div>
            <div><label className="label">Depreciation / mo</label><input type="number" className="input" value={vForm.monthlyDepreciation} onChange={(e) => setVForm({ ...vForm, monthlyDepreciation: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setVModal(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={dModal} onClose={() => setDModal(false)} title="Add New Driver Account" size="md">
        <form onSubmit={handleAddDriver} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Full Name</label><input required className="input" value={dForm.fullName} onChange={(e) => setDForm({ ...dForm, fullName: e.target.value })} /></div>
            <div><label className="label">Phone</label><input className="input" value={dForm.phone} onChange={(e) => setDForm({ ...dForm, phone: e.target.value })} /></div>
            <div><label className="label">Username</label><input required className="input" value={dForm.username} onChange={(e) => setDForm({ ...dForm, username: e.target.value })} /></div>
            <div><label className="label">Initial Password (min 8)</label><input required type="password" minLength={8} className="input" value={dForm.password} onChange={(e) => setDForm({ ...dForm, password: e.target.value })} /></div>
            <div><label className="label">Assign Lorry</label>
              <select className="input" value={dForm.assignedVehicleId} onChange={(e) => setDForm({ ...dForm, assignedVehicleId: e.target.value })}>
                <option value="">— Unassigned —</option>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number}</option>)}
              </select>
            </div>
            <div><label className="label">Monthly Salary (₹)</label><input type="number" className="input" value={dForm.defaultMonthlySalary} onChange={(e) => setDForm({ ...dForm, defaultMonthlySalary: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setDModal(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Existing Driver Profile Modal */}
      <Modal open={Boolean(editingDriver)} onClose={() => setEditingDriver(null)} title={`Edit Driver — ${editingDriver?.driver_code || ''}`} size="md">
        <form onSubmit={handleEditDriver} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Full Name</label><input required className="input" value={editDForm.fullName} onChange={(e) => setEditDForm({ ...editDForm, fullName: e.target.value })} /></div>
            <div><label className="label">Phone Number</label><input className="input" value={editDForm.phone} onChange={(e) => setEditDForm({ ...editDForm, phone: e.target.value })} /></div>
            <div><label className="label">Login Username</label><input required className="input font-mono" value={editDForm.username} onChange={(e) => setEditDForm({ ...editDForm, username: e.target.value })} /></div>
            <div><label className="label">License Number</label><input className="input" value={editDForm.licenseNumber} onChange={(e) => setEditDForm({ ...editDForm, licenseNumber: e.target.value })} /></div>
            <div><label className="label">Assigned Lorry</label>
              <select className="input" value={editDForm.assignedVehicleId} onChange={(e) => setEditDForm({ ...editDForm, assignedVehicleId: e.target.value })}>
                <option value="">— Unassigned —</option>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number}</option>)}
              </select>
            </div>
            <div><label className="label">Monthly Salary (₹)</label><input type="number" className="input" value={editDForm.defaultMonthlySalary} onChange={(e) => setEditDForm({ ...editDForm, defaultMonthlySalary: e.target.value })} /></div>
          </div>
          <div>
            <label className="label">Reset Password (leave blank to keep current)</label>
            <input type="password" minLength={8} className="input" placeholder="Min 8 characters" value={editDForm.resetPassword} onChange={(e) => setEditDForm({ ...editDForm, resetPassword: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setEditingDriver(null)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
