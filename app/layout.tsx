import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./styles/v40/v40-batch9-reset-guard.css";
import "./styles/v40/v40-html-exact.css";
import "./styles/v40-p01-foundation.css";
import { ToastProvider } from "@/components/ui/toast";
import { AdaNavigationTransition } from "@/components/branding/AdaNavigationTransition";
import { isV40DemoPreviewMode } from "@/lib/auth/authMode";
import { LanguageProvider } from "@/lib/i18n";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { V40DataSourceProvider } from "@/lib/v40-frontend/data-sources/V40DataSourceProvider";

export const metadata: Metadata = {
  title: "ADA OPS Livestream",
  description: "Livestream Operations Management",
  applicationName: "ADA OPS",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "ADA OPS",
    statusBarStyle: "default",
    startupImage: [{ url: "/pwa-splash", media: "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)" }],
  },
};

export const viewport: Viewport = { themeColor: "#07183B" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const demoPreviewEnabled = isV40DemoPreviewMode();
  const contentTree = (
    <QueryProvider>
      <LanguageProvider defaultLanguage="vi">
        <ToastProvider hideViewport={demoPreviewEnabled}>
          <V40DataSourceProvider enabled={demoPreviewEnabled}>
            {demoPreviewEnabled ? children : <AdaNavigationTransition>{children}</AdaNavigationTransition>}
          </V40DataSourceProvider>
        </ToastProvider>
      </LanguageProvider>
    </QueryProvider>
  );
  return (
    <html
      lang="vi"
      className={demoPreviewEnabled ? undefined : "h-full"}
      data-v40-demo={demoPreviewEnabled ? "1" : undefined}
    >
      <body
        className={
          demoPreviewEnabled
            ? undefined
            : "ada-v40-body min-h-full bg-background font-sans antialiased"
        }
      >
        {contentTree}
      </body>
    </html>
  );
}
