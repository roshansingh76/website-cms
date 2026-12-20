'use client';

// ── REDESIGN v3.9: Team panel redesign ──────────────────────────────────────
// Same actions and logic as v3 (invite with presets incl. Viewer, copy
// invite link, per-member preset apply, edit access, remove), clearer UI:
// - Preset picker as selectable cards (Viewer / Editor / Publisher / Custom)
//   with plain-language descriptions instead of plain buttons.
// - Permission matrix as segmented No-access/View/Edit controls per module
//   instead of nine dropdown selects.
// - Members as cards with initial avatars and per-website access chips
//   (preset + can-publish badges) instead of one hard-to-read text line,
//   with a clear action row (Edit access / Apply preset / Remove).
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  inviteSubUser,
  listInvitations,
  revokeInvitation,
  listTeamMembers,
  updateSiteAccess,
  applyAccessPreset,
  removeSubUser,
} from '@/actions/access';
import { MODULE_KEYS, PRESET_PERMISSIONS, type ModuleKey } from '@/types';
import { Users, Mail, Trash2, Copy, Rocket, X, Check } from 'lucide-react';

type Level = 'NONE' | 'VIEW' | 'EDIT';
type Preset = 'EDITOR' | 'PUBLISHER' | 'CUSTOM';
type PresetCard = 'VIEWER' | Preset;

interface WebsiteOption {
  id: number;
  name: string;
}

interface MemberRow {
  id: number;
  name: string;
  email: string;
  status?: string | null;
  isActive?: boolean | null;
  siteAccesses: Array<{
    id: number;
    websiteId: number;
    permissions: unknown;
    canPublish: boolean;
    preset: string;
  }>;
}

interface InvitationRow {
  id: number;
  email: string;
  token?: string;
  websiteIds: unknown;
  expiresAt: string;
  acceptedAt: string | null;
}

const MODULE_LABELS: Record<ModuleKey, string> = {
  pages: 'Pages',
  blog: 'Blog',
  media: 'Media',
  navigation: 'Navigation',
  contact: 'Contact',
  forms: 'Forms',
  seo: 'SEO',
  theme: 'Theme',
  templates: 'Templates',
};

const PRESET_CARDS: Array<{ key: PresetCard; title: string; desc: string }> = [
  { key: 'VIEWER', title: 'Viewer', desc: 'Can view everything, but cannot change anything.' },
  { key: 'EDITOR', title: 'Editor', desc: 'Create and edit content on the selected websites. Cannot publish.' },
  { key: 'PUBLISHER', title: 'Publisher', desc: 'Editor powers, plus can publish websites live.' },
  { key: 'CUSTOM', title: 'Custom', desc: 'Choose access module-by-module below.' },
];

function blankMatrix(preset: Preset): Record<ModuleKey, Level> {
  if (preset !== 'CUSTOM') return { ...PRESET_PERMISSIONS[preset].permissions };
  return Object.fromEntries(MODULE_KEYS.map((m) => [m, 'NONE' as Level])) as Record<ModuleKey, Level>;
}

const LEVEL_OPTIONS: Array<{ value: Level; label: string; activeClass: string }> = [
  { value: 'NONE', label: 'No access', activeClass: 'bg-gray-200 text-gray-700' },
  { value: 'VIEW', label: 'View', activeClass: 'bg-blue-600 text-white' },
  { value: 'EDIT', label: 'Edit', activeClass: 'bg-indigo-600 text-white' },
];

function PermissionMatrix({
  value,
  onChange,
  canPublish,
  onCanPublishChange,
  disabled,
}: {
  value: Record<ModuleKey, Level>;
  onChange: (v: Record<ModuleKey, Level>) => void;
  canPublish: boolean;
  onCanPublishChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <div className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        {MODULE_KEYS.map((m) => (
          <div key={m} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-sm font-medium text-gray-800">{MODULE_LABELS[m]}</span>
            <div className="flex rounded-md border border-gray-300 p-0.5" role="radiogroup" aria-label={`${MODULE_LABELS[m]} access`}>
              {LEVEL_OPTIONS.map((opt) => {
                const active = value[m] === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() => onChange({ ...value, [m]: opt.value })}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      active ? opt.activeClass : 'text-gray-500 hover:bg-gray-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-gray-800">
        <input
          type="checkbox"
          checked={canPublish}
          disabled={disabled}
          onChange={(e) => onCanPublishChange(e.target.checked)}
          className="h-4 w-4 rounded text-blue-600"
        />
        <Rocket size={15} className="text-gray-400" />
        Can publish websites live
      </label>
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_COLORS = ['bg-blue-600', 'bg-violet-600', 'bg-emerald-600', 'bg-amber-600', 'bg-rose-600', 'bg-cyan-600'];
const avatarColor = (name: string) => AVATAR_COLORS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];

export function TeamPanel({ websites }: { websites: WebsiteOption[] }) {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Invite form state
  const [email, setEmail] = useState('');
  const [preset, setPreset] = useState<Preset>('EDITOR');
  const [matrix, setMatrix] = useState<Record<ModuleKey, Level>>(blankMatrix('EDITOR'));
  const [canPublish, setCanPublish] = useState(false);
  const [websiteIds, setWebsiteIds] = useState<number[]>([]);
  const [inviting, setInviting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [viewerActive, setViewerActive] = useState(false);

  // Edit-access state (one member at a time)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editWebsiteIds, setEditWebsiteIds] = useState<number[]>([]);
  const [editMatrix, setEditMatrix] = useState<Record<ModuleKey, Level>>(blankMatrix('CUSTOM'));
  const [editCanPublish, setEditCanPublish] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [memberResult, inviteResult] = await Promise.all([listTeamMembers(), listInvitations()]);
    if (memberResult.success && memberResult.data) setMembers(memberResult.data as unknown as MemberRow[]);
    else if (!memberResult.success) setError(memberResult.error);
    if (inviteResult.success && inviteResult.data) setInvitations(inviteResult.data as unknown as InvitationRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeCard: PresetCard = viewerActive ? 'VIEWER' : preset;

  function handlePresetChange(next: Preset) {
    setViewerActive(false);
    setPreset(next);
    setMatrix(blankMatrix(next));
    setCanPublish(next !== 'CUSTOM' ? PRESET_PERMISSIONS[next].canPublish : false);
  }

  function handleViewerPreset() {
    setViewerActive(true);
    setPreset('CUSTOM');
    setMatrix(Object.fromEntries(MODULE_KEYS.map((m) => [m, 'VIEW' as Level])) as Record<ModuleKey, Level>);
    setCanPublish(false);
  }

  function handleCardSelect(card: PresetCard) {
    if (card === 'VIEWER') handleViewerPreset();
    else handlePresetChange(card);
  }

  async function copyInviteLink(token: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/invite/${token}`);
      setMessage('Invite link copied — share it with the team member.');
      setError(null);
    } catch {
      setError('Could not copy the link automatically — check the inbox for the invitation email.');
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (websiteIds.length === 0) {
      setError('Select at least one website for this invitation.');
      return;
    }
    setInviting(true);
    try {
      const result = await inviteSubUser({
        email: email.trim(),
        websiteIds,
        preset,
        permissions: preset === 'CUSTOM' ? matrix : undefined,
        canPublish: preset === 'CUSTOM' ? canPublish : undefined,
      });
      if (result.success) {
        setMessage(`Invitation sent to ${email.trim()} (valid for 7 days).`);
        setEmail('');
        setWebsiteIds([]);
        await load();
      } else {
        setError(result.error);
      }
    } finally {
      setInviting(false);
    }
  }

  async function handleRevoke(id: number) {
    const result = await revokeInvitation(id);
    if (result.success) await load();
    else setError(result.error);
  }

  function websiteName(id: number): string {
    return websites.find((w) => w.id === id)?.name ?? `Website #${id}`;
  }

  function openEditor(member: MemberRow) {
    setEditingId(editingId === member.id ? null : member.id);
    setEditWebsiteIds(member.siteAccesses.map((a) => a.websiteId));
    const first = member.siteAccesses[0];
    const perms = (first?.permissions ?? {}) as Partial<Record<ModuleKey, Level>>;
    setEditMatrix({
      ...blankMatrix('CUSTOM'),
      ...Object.fromEntries(MODULE_KEYS.map((m) => [m, perms[m] ?? 'NONE'])),
    } as Record<ModuleKey, Level>);
    setEditCanPublish(Boolean(first?.canPublish));
    setError(null);
  }

  async function handleSaveAccess() {
    if (!editingId) return;
    setSaving(true);
    setError(null);
    try {
      const result = await updateSiteAccess(editingId, {
        websiteIds: editWebsiteIds,
        permissions: editMatrix,
        canPublish: editCanPublish,
      });
      if (result.success) {
        setEditingId(null);
        setMessage('Access updated.');
        await load();
      } else {
        setError(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handlePresetApply(userId: number, p: 'EDITOR' | 'PUBLISHER') {
    const member = members.find((m) => m.id === userId);
    const ids = member?.siteAccesses.map((a) => a.websiteId) ?? [];
    if (ids.length === 0) {
      setError('Give this member at least one website first (Edit access).');
      return;
    }
    const result = await applyAccessPreset(userId, ids, p);
    if (result.success) {
      setMessage(`${p === 'EDITOR' ? 'Editor' : 'Publisher'} preset applied.`);
      await load();
    } else {
      setError(result.error);
    }
  }

  async function handleRemove(userId: number) {
    if (!confirm('Remove this sub-user and all of their site access?')) return;
    const result = await removeSubUser(userId);
    if (result.success) await load();
    else setError(result.error);
  }

  const pendingInvitations = invitations.filter(
    (i) => !i.acceptedAt && new Date(i.expiresAt) > new Date(),
  );

  const websiteChips = (selected: number[], toggle: (id: number) => void) => (
    <div className="flex flex-wrap gap-2">
      {websites.map((w) => {
        const on = selected.includes(w.id);
        return (
          <button
            key={w.id}
            type="button"
            onClick={() => toggle(w.id)}
            aria-pressed={on}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
              on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-blue-400 hover:text-blue-700'
            }`}
          >
            {on && <Check size={14} />}
            {w.name}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="max-w-4xl space-y-6">
      {message && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss" className="text-green-600 hover:text-green-800"><X size={16} /></button>
        </div>
      )}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-red-500"><X size={16} /></button>
        </div>
      )}

      {/* Invite */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <Mail size={18} className="text-gray-400" /> Invite a team member
        </h2>
        <p className="mb-4 mt-1 text-sm text-gray-500">
          They receive an email invitation (valid 7 days) and join as a sub-user with only the
          access you choose here. You can change it later any time.
        </p>
        <form onSubmit={handleInvite} className="space-y-5">
          <div className="max-w-sm">
            <Input
              label="Email address"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
            />
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-gray-700">Websites they can access</p>
            {websites.length === 0 ? (
              <p className="text-sm text-gray-400">You have no websites yet.</p>
            ) : (
              websiteChips(websiteIds, (id) =>
                setWebsiteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
              )
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-gray-700">Access level</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {PRESET_CARDS.map((card) => {
                const active = activeCard === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => handleCardSelect(card.key)}
                    aria-pressed={active}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <span className={`flex items-center gap-1.5 text-sm font-semibold ${active ? 'text-blue-800' : 'text-gray-800'}`}>
                      {active && <Check size={14} className="text-blue-600" />}
                      {card.title}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-gray-500">{card.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {preset === 'CUSTOM' && (
            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">
                Module access{viewerActive ? ' — Viewer preset (all View; adjust if needed)' : ''}
              </p>
              <PermissionMatrix
                value={matrix}
                onChange={setMatrix}
                canPublish={canPublish}
                onCanPublishChange={setCanPublish}
              />
            </div>
          )}

          <Button type="submit" loading={inviting} disabled={websites.length === 0}>
            Send invitation
          </Button>
        </form>
      </section>

      {/* Pending invitations */}
      {pendingInvitations.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Pending invitations ({pendingInvitations.length})</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {pendingInvitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-700">
                  {initials(inv.email)}
                </span>
                <span className="text-gray-800">
                  {inv.email}
                  <span className="block text-xs text-gray-400">expires {new Date(inv.expiresAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                </span>
                <span className="ml-auto flex gap-1">
                  {inv.token && (
                    <Button size="sm" variant="secondary" onClick={() => void copyInviteLink(inv.token!)}>
                      <Copy size={13} /> Copy invite link
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="text-red-500" onClick={() => void handleRevoke(inv.id)}>
                    Revoke
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Members */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-gray-900">
          <Users size={18} className="text-gray-400" /> Team members
          {!loading && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{members.length}</span>}
        </h2>
        <p className="mb-4 text-sm text-gray-500">Sub-users in your account and the websites each of them can access.</p>
        {loading ? (
          <p className="py-6 text-center text-sm text-gray-400">Loading team…</p>
        ) : members.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 px-4 py-8 text-center">
            <p className="text-sm font-medium text-gray-700">No team members yet</p>
            <p className="mt-1 text-sm text-gray-400">Invite someone above — they’ll appear here once they accept.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {members.map((member) => {
              const suspended = member.isActive === false || (member.status && member.status !== 'ACTIVE');
              return (
                <div key={member.id} className="rounded-lg border border-gray-200 p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarColor(member.name || member.email)}`}>
                      {initials(member.name || member.email)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm text-gray-900">
                        <span className="font-semibold">{member.name}</span>
                        {suspended && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Suspended</span>}
                      </p>
                      <p className="truncate text-sm text-gray-400">{member.email}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {member.siteAccesses.length === 0 ? (
                          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-500">No website access yet</span>
                        ) : (
                          member.siteAccesses.map((a) => (
                            <span key={a.id} className="flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-700">
                              {websiteName(a.websiteId)}
                              <span className="rounded bg-blue-100 px-1.5 py-0.5 font-semibold text-blue-700">{a.preset}</span>
                              {a.canPublish && (
                                <span className="flex items-center gap-0.5 rounded bg-green-100 px-1.5 py-0.5 font-semibold text-green-700">
                                  <Rocket size={11} /> Can publish
                                </span>
                              )}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-3">
                    <Button size="sm" variant="secondary" onClick={() => openEditor(member)}>
                      {editingId === member.id ? 'Close access editor' : 'Edit access'}
                    </Button>
                    <span className="mx-1 text-xs text-gray-300">|</span>
                    <span className="text-xs text-gray-400">Apply preset:</span>
                    <Button size="sm" variant="ghost" onClick={() => void handlePresetApply(member.id, 'EDITOR')}>Editor</Button>
                    <Button size="sm" variant="ghost" onClick={() => void handlePresetApply(member.id, 'PUBLISHER')}>Publisher</Button>
                    <Button size="sm" variant="ghost" className="ml-auto text-red-500" onClick={() => void handleRemove(member.id)}>
                      <Trash2 size={13} /> Remove
                    </Button>
                  </div>

                  {editingId === member.id && (
                    <div className="mt-3 space-y-4 rounded-lg bg-gray-50 p-4">
                      <p className="text-sm font-medium text-gray-800">Access for {member.name}</p>
                      <div>
                        <p className="mb-2 text-sm text-gray-600">Websites</p>
                        {websiteChips(editWebsiteIds, (id) =>
                          setEditWebsiteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
                        )}
                      </div>
                      <PermissionMatrix
                        value={editMatrix}
                        onChange={setEditMatrix}
                        canPublish={editCanPublish}
                        onCanPublishChange={setEditCanPublish}
                      />
                      <div className="flex gap-2">
                        <Button size="sm" loading={saving} onClick={() => void handleSaveAccess()}>
                          <Check size={14} /> Save access
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
