import React from 'react';
import { Check } from 'lucide-react';

// REDESIGN: same split-screen structure as the original auth layout, with
// KiroCMS branding, clearer feature copy, and a proper footer. The login
// form itself (two-step, distinct errors) lives in (auth)/login/page.tsx.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      {/* Left branding panel — hidden on mobile */}
      <div
        className="relative hidden w-2/5 flex-col justify-between overflow-hidden p-10 lg:flex"
        style={{
          background: 'linear-gradient(150deg, #1e1b4b 0%, #3730a3 55%, #0f172a 115%)',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.05]"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,.9) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
          }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="2" y="2" width="8" height="8" rx="2" fill="#a5b4fc" />
              <rect x="12" y="2" width="8" height="8" rx="2" fill="#818cf8" />
              <rect x="2" y="12" width="8" height="8" rx="2" fill="#818cf8" />
              <rect x="12" y="12" width="8" height="8" rx="2" fill="#c7d2fe" opacity="0.6" />
            </svg>
          </div>
          <span className="text-lg font-bold tracking-tight text-white">KiroCMS</span>
        </div>

        <div className="relative z-10 flex flex-col gap-9">
          <div>
            <h2 className="text-4xl font-bold leading-tight tracking-tight text-white">
              Build faster.
              <br />
              Publish smarter.
            </h2>
            <p className="mt-4 max-w-sm text-base leading-relaxed text-indigo-200">
              One workspace for every client website — with clear roles, permissions and publishing.
            </p>
          </div>

          <ul className="flex flex-col gap-4">
            {[
              ['Multi-language content', 'Publish every page in every language your clients need.'],
              ['Visual page editor', 'Section-based editing with an instant, in-page live preview.'],
              ['Role-based access', 'Super Admin, account owners and team members — each sees only their permissions.'],
            ].map(([title, desc]) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/30 ring-1 ring-indigo-400/40">
                  <Check className="h-3.5 w-3.5 text-indigo-200" strokeWidth={2.5} />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-white">{title}</span>
                  <span className="block text-sm text-indigo-200/90">{desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10">
          <p className="text-xs text-indigo-300/70">© 2026 KiroCMS. All rights reserved.</p>
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex flex-1 flex-col items-center justify-center bg-white px-4 py-12">
        <div className="mb-8 flex items-center gap-2 lg:hidden">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600">
            <svg width="20" height="20" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="2" y="2" width="8" height="8" rx="2" fill="#c7d2fe" />
              <rect x="12" y="2" width="8" height="8" rx="2" fill="#a5b4fc" />
              <rect x="2" y="12" width="8" height="8" rx="2" fill="#a5b4fc" />
              <rect x="12" y="12" width="8" height="8" rx="2" fill="#e0e7ff" opacity="0.7" />
            </svg>
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900">KiroCMS</span>
        </div>

        <div className="w-full max-w-md" style={{ animation: 'authFadeIn 0.35s ease both' }}>
          {children}
        </div>

        <style>{`
          @keyframes authFadeIn {
            from { opacity: 0; transform: translateY(10px); }
            to   { opacity: 1; transform: translateY(0); }
          }
        `}</style>
      </div>
    </div>
  );
}
