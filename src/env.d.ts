/// <reference types="astro/client" />
/// <reference path="../worker-configuration.d.ts" />

interface ImportMetaEnv {
  readonly BLOG_PREVIEW_SERIES_2?: string;
  readonly CMS_PASSWORD: string;
  readonly CMS_ACTOR_ID: string;
  readonly SITE_URL?: string;
  readonly RESEND_API_KEY?: string;
  readonly BOOKING_NOTIFICATION_EMAIL?: string;
  readonly BOOKING_NOTIFICATION_FROM?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare namespace Cloudflare {
  interface Env {
    CMS_PASSWORD: string;
    CMS_ACTOR_ID: string;
    RESEND_API_KEY?: string;
    BOOKING_NOTIFICATION_EMAIL?: string;
    BOOKING_NOTIFICATION_FROM?: string;
    BLOG_PREVIEW_SERIES_2?: string;
    CF_PAGES_BRANCH?: string;
  }
}

declare namespace App {
  interface Locals {
    runtime: {
      env: Cloudflare.Env;
      cf: IncomingRequestCfProperties;
      ctx: ExecutionContext;
    };
  }
}
