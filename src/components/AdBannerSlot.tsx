import React from "react";
import { ArrowUpRight, Mail, MessageCircle } from "lucide-react";
import { CONTACT_INFO } from "../types";

interface AdBannerSlotProps {
  variant: "leaderboard" | "sidebar";
  slotId: string;
  headline: string;
  description: string;
  dimensionsLabel: string;
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({
  variant,
  slotId,
  headline,
  description,
  dimensionsLabel,
}) => {
  if (variant === "leaderboard") {
    return (
      <aside
        aria-label={`Advertisement space: ${headline}`}
        data-ad-slot={slotId}
        className="bg-white border border-slate-200 rounded-xl px-6 py-5"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Advertisement</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{dimensionsLabel}</span>
              <span aria-hidden="true">·</span>
              <span>Google AdSense &amp; Direct Sponsor Ready</span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-slate-900">
              {headline}
            </p>
            <p className="mt-0.5 text-xs text-slate-600 leading-relaxed max-w-2xl">
              {description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href={CONTACT_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Sponsor via WhatsApp</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <a
              href={CONTACT_INFO.emailHref}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email Inquiry</span>
            </a>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label={`Sidebar advertisement space: ${headline}`}
      data-ad-slot={slotId}
      className="p-6 border-t border-slate-200 bg-slate-50/60"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
        <span>Advertisement</span>
        <span className="font-mono tabular-nums">{dimensionsLabel}</span>
      </div>
      <p className="mt-2 text-sm font-semibold text-slate-900">{headline}</p>
      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
        {description}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          href={CONTACT_INFO.whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Book Ad Banner</span>
        </a>
        <a
          href={CONTACT_INFO.emailHref}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
        >
          <span>{CONTACT_INFO.email}</span>
        </a>
      </div>
    </aside>
  );
};
