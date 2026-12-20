'use client';

// ── REDESIGN: working Clients admin ──────────────────────────────────────────
// The original Clients page rendered <ClientTable/> with NO handlers (View /
// Suspend buttons did nothing) and had no way to create a client at all,
// even though the createClientAccount server action existed.
// This component wires everything up:
//  - "Create client" modal → createClientAccount() (tenant + CLIENT owner,
//    plan limits, verification email). Temporary password is generated here,
//    shown ONCE on success for secure sharing, and the owner is told to
//    change it after first sign-in (Settings → Change password).
//  - View → /admin/clients/[id] (existing detail page).
//  - Suspend / Reactivate with a confirmation dialog → suspendTenant() /
//    activateTenant() from actions/super-admin.ts, then router.refresh().
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, Plus, RefreshCw, X } from 'lucide-react';
import { ClientTable, type TenantRow } from '@/components/super-admin/ClientTable';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { createClientAccount, suspendTenant, activateTenant } from '@/actions/super-admin';

function generatePassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%';
  let out = '';
  for (let i = 0; i < 14; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return `${out}9!`;
}

export interface AdminClientsProps {
  tenants: TenantRow[];
  // `price` is optional: the Clients page query no longer selects it
  // (selecting fields the deployed client/DB lacks crashes the page).
  // It is shown only when a positive price was actually loaded.
  plans: { id: number; name: string; price?: number; maxWebsites: number; maxSubUsers: number }[];
}

export function AdminClients({ tenants, plans }: AdminClientsProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmTenant, setConfirmTenant] = useState<TenantRow | null>(null);
  const [busy, setBusy] = useState(false);

  // Create-client form state
  const [tenantName, setTenantName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [planId, setPlanId] = useState<number>(plans[0]?.id ?? 0);
  const [password, setPassword] = useState(() => generatePassword());
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string; planName: string } | null>(null);

  const selectedPlan = useMemo(() => plans.find((p) => p.id === planId), [plans, planId]);

  function openCreate() {
    setCreated(null);
    setFormError(null);
    setBusy(false);
    setCreateOpen(true);
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    const result = await createClientAccount({
      tenantName: tenantName.trim(),
      name: ownerName.trim(),
      email: email.trim(),
      password,
      planId,
    });
    setBusy(false);
    if (!result.success) {
      setFormError(result.error);
      return;
    }
    setCreated({
      email: email.trim().toLowerCase(),
      password,
      planName: selectedPlan?.name ?? '—',
    });
    setTenantName(''); setOwnerName(''); setEmail('');
    setPassword(generatePassword());
    router.refresh();
  }

  async function onToggleStatus(id: number, _current: string) {
    const tenant = tenants.find((t) => t.id === id);
    if (tenant) setConfirmTenant(tenant);
  }

  async function confirmToggle() {
    if (!confirmTenant) return;
    setBusy(true);
    const result = confirmTenant.status === 'ACTIVE'
      ? await suspendTenant(confirmTenant.id)
      : await activateTenant(confirmTenant.id);
    setBusy(false);
    setConfirmTenant(null);
    if (result.success) router.refresh();
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Clients</h1>
          <p className="mt-1 text-sm text-gray-500">
            Client accounts (tenants), their owners and plans. Each client gets an isolated workspace.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus size={16} /> Create client
        </Button>
      </div>

      <ClientTable
        tenants={tenants}
        onView={(id) => router.push(`/admin/clients/${id}`)}
        onToggleStatus={onToggleStatus}
      />

      {/* ── Create client ── */}
      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create client account" size="lg">
        {created ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
              <Check className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                <strong>{created.email}</strong> is ready on the <strong>{created.planName}</strong> plan
                (verification email sent). Share the temporary password securely — it is shown only once.
                The owner should change it after first sign-in under <em>Account settings → Change password</em>.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-100 px-3 py-2.5 font-mono text-sm text-slate-800">{created.password}</code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void navigator.clipboard?.writeText(created.password)}
              >
                <Copy size={14} /> Copy
              </Button>
            </div>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setCreateOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={onCreate} className="flex flex-col gap-4">
            <p className="text-sm text-slate-500">
              Creates the client company (tenant) and its owner account in one step. The owner gets full
              access inside their own account only, within the plan&apos;s website/team limits.
            </p>
            {formError && (
              <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>
            )}
            <Input label="Company / account name" value={tenantName} onChange={(e) => setTenantName(e.target.value)} placeholder="e.g. Bluefin Studio" required />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Owner full name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="e.g. Jordan Lee" required />
              <Input label="Owner email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jordan@bluefin.com" required />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="plan" className="mb-1.5 block text-[13px] font-semibold text-slate-600">Plan</label>
              <select
                id="plan"
                value={planId}
                onChange={(e) => setPlanId(Number(e.target.value))}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/20"
                required
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{typeof p.price === 'number' && p.price > 0 ? ` — $${p.price}/mo` : ''} · up to {p.maxWebsites} websites · {p.maxSubUsers} team members
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="temp-password" className="mb-1.5 block text-[13px] font-semibold text-slate-600">
                Temporary password <span className="font-normal text-slate-400">(share securely; owner changes it after sign-in)</span>
              </label>
              <div className="flex gap-2">
                <input
                  id="temp-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/20"
                  required
                  minLength={8}
                  autoComplete="off"
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => setPassword(generatePassword())} aria-label="Generate a new password">
                  <RefreshCw size={14} /> Generate
                </Button>
              </div>
            </div>
            <div className="mt-1 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" loading={busy} disabled={!selectedPlan}>Create client</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ── Suspend / reactivate confirmation ── */}
      <Modal
        isOpen={!!confirmTenant}
        onClose={() => setConfirmTenant(null)}
        title={confirmTenant?.status === 'ACTIVE' ? 'Suspend this client?' : 'Reactivate this client?'}
      >
        {confirmTenant && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600">
              {confirmTenant.status === 'ACTIVE' ? (
                <>“<strong>{confirmTenant.name}</strong>” will no longer be able to sign in, and its live
                websites will show a maintenance page. No data is deleted — you can reactivate any time.</>
              ) : (
                <>“<strong>{confirmTenant.name}</strong>” will be able to sign in again and its websites will
                return to their previous status.</>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmTenant(null)}>
                <X size={14} className="mr-1 inline" /> Cancel
              </Button>
              <Button variant={confirmTenant.status === 'ACTIVE' ? 'destructive' : 'primary'} loading={busy} onClick={confirmToggle}>
                {confirmTenant.status === 'ACTIVE' ? 'Suspend account' : 'Reactivate account'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
