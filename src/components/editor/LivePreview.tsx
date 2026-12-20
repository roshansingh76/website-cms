'use client';

import React, { useRef, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';

export interface LivePreviewProps {
  websiteId: number;
  pageId: number;
  previewToken?: string;
}

export function LivePreview({ websiteId, pageId, previewToken }: LivePreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const previewUrl = `/api/preview?websiteId=${websiteId}&pageId=${pageId}${
    previewToken ? `&token=${encodeURIComponent(previewToken)}` : ''
  }`;

  const reload = useCallback(() => {
    if (iframeRef.current) {
      iframeRef.current.src = previewUrl;
    }
  }, [previewUrl]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center justify-between border-b border-gray-200 bg-gray-50 px-4 py-2">
        <span className="truncate text-xs text-gray-500">{previewUrl}</span>
        <button
          onClick={reload}
          className="ml-2 rounded p-1.5 text-gray-500 hover:bg-gray-200 hover:text-gray-700"
          aria-label="Reload preview"
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {/* iframe */}
      <iframe
        ref={iframeRef}
        src={previewUrl}
        title="Site preview"
        className="h-full w-full flex-1 border-0 bg-white"
        sandbox="allow-scripts allow-same-origin allow-forms"
      />
    </div>
  );
}
