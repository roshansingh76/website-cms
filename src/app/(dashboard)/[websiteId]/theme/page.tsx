'use client';

import React, { useState, useEffect } from 'react';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { updateTheme, updateCustomCss, getTheme } from '@/actions/theme';
import { Button } from '@/components/ui/Button';
import { BUTTON_STYLES, THEME_FONTS } from '@/lib/contrast';

interface ThemePageProps {
  params: Promise<{ websiteId: string }>;
}

const FONT_OPTIONS = ['Inter', 'Roboto', 'Lato', 'Montserrat', 'Open Sans', 'Playfair Display'];
type ThemeFont = (typeof THEME_FONTS)[number];
type ThemeButtonStyle = (typeof BUTTON_STYLES)[number];

function validThemeFont(value: string): ThemeFont {
  return THEME_FONTS.find((font) => font === value) ?? 'Inter';
}

function validButtonStyle(value: string): ThemeButtonStyle {
  return BUTTON_STYLES.find((style) => style === value) ?? 'rounded';
}

export default function ThemePage({ params }: ThemePageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [primaryColor, setPrimaryColor] = useState('#2563eb');
  const [secondaryColor, setSecondaryColor] = useState('#64748b');
  const [accentColor, setAccentColor] = useState('#f59e0b');
  const [headingFont, setHeadingFont] = useState('Inter');
  const [bodyFont, setBodyFont] = useState('Inter');
  const [buttonStyle, setButtonStyle] = useState('rounded');
  // v5.0 layout possibilities
  const [layoutWidth, setLayoutWidth] = useState('boxed');
  const [headerLayout, setHeaderLayout] = useState('logo-left');
  const [headerSticky, setHeaderSticky] = useState(true);
  const [footerLayout, setFooterLayout] = useState('columns');
  const [customCss, setCustomCss] = useState('');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    params.then(async ({ websiteId: wId }) => {
      const id = parsePositiveSafeInteger(wId);
      setWebsiteId(id);
      if (!id) return;
      const result = await getTheme(id);
      if (result.success && result.data) {
        const t = result.data;
        setPrimaryColor(t.primaryColor);
        setSecondaryColor(t.secondaryColor);
        setAccentColor(t.accentColor);
        setHeadingFont(t.headingFont);
        setBodyFont(t.bodyFont);
        setButtonStyle(t.buttonStyle);
        // v5.0 fields exist after the theme_layout migration; older rows
        // (pre-generated client) may not carry them — defaults apply.
        const anyTheme = t as typeof t & { layoutWidth?: string; headerLayout?: string; headerSticky?: boolean; footerLayout?: string };
        if (anyTheme.layoutWidth) setLayoutWidth(anyTheme.layoutWidth);
        if (anyTheme.headerLayout) setHeaderLayout(anyTheme.headerLayout);
        if (typeof anyTheme.headerSticky === 'boolean') setHeaderSticky(anyTheme.headerSticky);
        if (anyTheme.footerLayout) setFooterLayout(anyTheme.footerLayout);
        setCustomCss(t.customCss ?? '');
      }
    });
  }, [params]);

  async function handleSave() {
    if (!websiteId) return;
    setLoading(true);
    setSaved(false);
    setSaveError('');
    try {
      // v5.0 fix: the old code ignored both results and always showed
      // "Saved" — even when the server rejected the update.
      const themeResult = await updateTheme(websiteId, {
        primaryColor, secondaryColor, accentColor,
        headingFont: validThemeFont(headingFont), bodyFont: validThemeFont(bodyFont),
        buttonStyle: validButtonStyle(buttonStyle),
        layoutWidth: layoutWidth as 'boxed' | 'wide' | 'full',
        headerLayout: headerLayout as 'logo-left' | 'logo-right' | 'centered',
        headerSticky,
        footerLayout: footerLayout as 'simple' | 'columns',
      });
      if (!themeResult.success) throw new Error(themeResult.error || 'Could not save the theme.');
      const cssResult = await updateCustomCss(websiteId, customCss);
      if (!cssResult.success) throw new Error(cssResult.error || 'Could not save the custom CSS.');
      setSaved(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Theme &amp; branding</h1>
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          {saveError && <span className="text-sm text-red-600">{saveError}</span>}
          <Button loading={loading} onClick={handleSave}>
            Save theme
          </Button>
        </div>
      </div>

      <div className="max-w-2xl space-y-8">
        {/* Colours */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Colours
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: 'Primary', value: primaryColor, set: setPrimaryColor },
              { label: 'Secondary', value: secondaryColor, set: setSecondaryColor },
              { label: 'Accent', value: accentColor, set: setAccentColor },
            ].map(({ label, value, set }) => (
              <div key={label} className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-gray-700">{label}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    className="h-10 w-10 cursor-pointer rounded border border-gray-300"
                  />
                  <input
                    type="text"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    className="h-10 w-full rounded-md border border-gray-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Fonts */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Fonts
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { label: 'Heading font', value: headingFont, set: setHeadingFont },
              { label: 'Body font', value: bodyFont, set: setBodyFont },
            ].map(({ label, value, set }) => (
              <div key={label} className="flex flex-col gap-1">
                <label className="text-sm font-medium text-gray-700">{label}</label>
                <select
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  className="h-10 rounded-md border border-gray-300 px-3 text-sm"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>

        {/* Button style */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Button style
          </h2>
          <div className="flex gap-4">
            {BUTTON_STYLES.map((style) => (
              <label key={style} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="buttonStyle"
                  value={style}
                  checked={buttonStyle === style}
                  onChange={() => setButtonStyle(style)}
                  className="text-blue-600"
                />
                <span className="capitalize">{style}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Layout (v5.0): container width, header arrangement, footer */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Layout
          </h2>
          <div className="space-y-5">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">Container width</label>
              <div className="flex flex-wrap gap-4">
                {[
                  { value: 'boxed', label: 'Boxed (1200px)' },
                  { value: 'wide', label: 'Wide (1400px)' },
                  { value: 'full', label: 'Full width' },
                ].map(({ value, label }) => (
                  <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="layoutWidth" value={value} checked={layoutWidth === value} onChange={() => setLayoutWidth(value)} className="text-blue-600" />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-gray-400">Applies to every section. Any section can override it in the editor (Section width).</p>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">Header menu</label>
              <div className="flex flex-wrap gap-4">
                {[
                  { value: 'logo-left', label: 'Logo left · menu right' },
                  { value: 'logo-right', label: 'Menu left · logo right' },
                  { value: 'centered', label: 'Centered' },
                ].map(({ value, label }) => (
                  <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="headerLayout" value={value} checked={headerLayout === value} onChange={() => setHeaderLayout(value)} className="text-blue-600" />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={headerSticky} onChange={(e) => setHeaderSticky(e.target.checked)} className="text-blue-600" />
              <span>Sticky header (stays visible while scrolling)</span>
            </label>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">Footer</label>
              <div className="flex flex-wrap gap-4">
                {[
                  { value: 'columns', label: 'Columns (brand · menu · contact · socials)' },
                  { value: 'simple', label: 'Simple' },
                ].map(({ value, label }) => (
                  <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="footerLayout" value={value} checked={footerLayout === value} onChange={() => setFooterLayout(value)} className="text-blue-600" />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Custom CSS */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-500">
            Custom CSS
          </h2>
          <textarea
            value={customCss}
            onChange={(e) => setCustomCss(e.target.value)}
            rows={10}
            placeholder="/* Add custom CSS here */"
            className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </section>
      </div>
    </div>
  );
}
