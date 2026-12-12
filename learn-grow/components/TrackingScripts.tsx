"use client";

import { useEffect, useState } from "react";
import { captureClickIds } from "@/utils/tracking";

interface TrackingConfig {
  isEnabled: boolean;
  metaPixelId?: string;
  tiktokPixelId?: string;
  ga4MeasurementId?: string;
  googleAdsConversionId?: string;
  linkedinPartnerId?: string;
}

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    _fbq?: any;
    ttq?: any;
    TiktokAnalyticsObject?: string;
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    _linkedin_partner_id?: string;
    _linkedin_data_partner_ids?: string[];
    lintrk?: any;
    __lgPixelsLoaded?: Record<string, boolean>;
  }
}

function injectExternalScript(id: string, src: string, onLoad?: () => void) {
  if (typeof document === "undefined") return;
  if (document.getElementById(id)) {
    if (onLoad) onLoad();
    return;
  }
  const script = document.createElement("script");
  script.id = id;
  script.async = true;
  script.src = src;
  if (onLoad) script.onload = onLoad;
  document.head.appendChild(script);
}

export default function TrackingScripts() {
  const [config, setConfig] = useState<TrackingConfig>(() => ({
    isEnabled: true,
    metaPixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || "",
    tiktokPixelId: process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || "",
    ga4MeasurementId: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || "",
    linkedinPartnerId: process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID || "",
  }));

  useEffect(() => {
    captureClickIds();

    const fetchConfig = async () => {
      const envMeta = process.env.NEXT_PUBLIC_META_PIXEL_ID || "";
      const envTikTok = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || "";
      const envGA4 = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || "";
      const envLinkedIn = process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID || "";

      try {
        const baseRaw = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5005";
        const apiUrl = baseRaw.endsWith("/api") ? baseRaw : `${baseRaw.replace(/\/+$/, "")}/api`;

        const res = await fetch(`${apiUrl}/tracking/config`);
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data) {
            setConfig({
              isEnabled: json.data.isEnabled !== false,
              metaPixelId: json.data.metaPixelId || envMeta,
              tiktokPixelId: json.data.tiktokPixelId || envTikTok,
              ga4MeasurementId: json.data.ga4MeasurementId || envGA4,
              googleAdsConversionId: json.data.googleAdsConversionId || "",
              linkedinPartnerId: json.data.linkedinPartnerId || envLinkedIn,
            });
          }
        }
      } catch {
        // Keep env fallback if backend is unavailable
      }
    };

    fetchConfig();
  }, []);

  useEffect(() => {
    if (!config.isEnabled || typeof window === "undefined") return;
    window.__lgPixelsLoaded = window.__lgPixelsLoaded || {};

    // 1. Meta Pixel (direct DOM injection so dynamic config IDs always execute)
    if (config.metaPixelId && !window.__lgPixelsLoaded[`meta:${config.metaPixelId}`]) {
      window.__lgPixelsLoaded[`meta:${config.metaPixelId}`] = true;
      if (!window.fbq) {
        const n: any = function (...args: any[]) {
          if (n.callMethod) n.callMethod.apply(n, args);
          else n.queue.push(args);
        };
        if (!window._fbq) window._fbq = n;
        n.push = n;
        n.loaded = true;
        n.version = "2.0";
        n.queue = [];
        window.fbq = n;
      }
      injectExternalScript("meta-pixel-fbevents", "https://connect.facebook.net/en_US/fbevents.js");
      window.fbq?.("init", config.metaPixelId);
      window.fbq?.("track", "PageView");
    }

    // 2. TikTok Pixel
    if (config.tiktokPixelId && !window.__lgPixelsLoaded[`tt:${config.tiktokPixelId}`]) {
      window.__lgPixelsLoaded[`tt:${config.tiktokPixelId}`] = true;
      window.TiktokAnalyticsObject = "ttq";
      const ttq = (window.ttq = window.ttq || []);
      const methods = [
        "page", "track", "identify", "instances", "debug", "on", "off",
        "once", "ready", "alias", "group", "enableCookie", "disableCookie",
        "holdConsent", "revokeConsent", "grantConsent",
      ];
      methods.forEach((m) => {
        ttq[m] = (...args: any[]) => ttq.push([m, ...args]);
      });
      injectExternalScript(
        "tiktok-pixel-events",
        `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(config.tiktokPixelId)}&lib=ttq`
      );
      ttq.page();
    }

    // 3. Google Analytics 4 / Google Ads
    if (config.ga4MeasurementId && !window.__lgPixelsLoaded[`ga4:${config.ga4MeasurementId}`]) {
      window.__lgPixelsLoaded[`ga4:${config.ga4MeasurementId}`] = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function (...args: any[]) {
        window.dataLayer!.push(args);
      };
      window.gtag("js", new Date());
      window.gtag("config", config.ga4MeasurementId, { page_path: window.location.pathname });
      if (config.googleAdsConversionId) {
        window.gtag("config", config.googleAdsConversionId);
      }
      injectExternalScript(
        "ga4-gtag-js",
        `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4MeasurementId)}`
      );
    }

    // 4. LinkedIn Insight Tag
    if (config.linkedinPartnerId && !window.__lgPixelsLoaded[`li:${config.linkedinPartnerId}`]) {
      window.__lgPixelsLoaded[`li:${config.linkedinPartnerId}`] = true;
      window._linkedin_partner_id = config.linkedinPartnerId;
      window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
      window._linkedin_data_partner_ids.push(config.linkedinPartnerId);
      if (!window.lintrk) {
        const lintrk: any = (a: any, b: any) => lintrk.q.push([a, b]);
        lintrk.q = [];
        window.lintrk = lintrk;
      }
      injectExternalScript("linkedin-insight-js", "https://snap.licdn.com/li.lms-analytics/insight.min.js");
    }
  }, [config]);

  return null;
}
