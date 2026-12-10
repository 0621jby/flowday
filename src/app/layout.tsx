import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaProvider } from "@/components/pwa";
import { themeStorageKey } from "@/modules/core/theme";
export const metadata: Metadata = {
  title: "FlowDay · 把今天，过得从容一点",
  description: "个人执行教练。为重要的事留出时间，从一个小小的行动开始。",
  icons: {
    icon: { url: "/pwa/favicon-32.png", sizes: "32x32", type: "image/png" },
    apple: {
      url: "/pwa/apple-touch-icon.png",
      sizes: "180x180",
      type: "image/png",
    },
  },
  appleWebApp: {
    capable: true,
    title: "FlowDay",
    statusBarStyle: "black-translucent",
  },
};
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#28513c",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem(${JSON.stringify(themeStorageKey)});if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}`,
          }}
        />
      </head>
      <body>
        <PwaProvider>{children}</PwaProvider>
      </body>
    </html>
  );
}
