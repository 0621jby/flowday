"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  Download,
  RefreshCw,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import "./pwa.css";

type InstallPrompt = Event & {
  prompt(): Promise<unknown>;
};
type InstallState = {
  prompt: InstallPrompt | null;
  installed: boolean;
  secure: boolean;
  platform: "ios" | "edge" | "android" | "desktop";
};
const initialInstall: InstallState = {
  prompt: null,
  installed: false,
  secure: true,
  platform: "desktop",
};
const InstallContext = createContext<
  InstallState & {
    requestInstall: () => Promise<boolean>;
    postponedUpdate: ReactNode;
  }
>({
  ...initialInstall,
  requestInstall: async () => false,
  postponedUpdate: null,
});

function updateBlocked() {
  if (
    document.querySelector(
      'dialog[open], [role="dialog"], [data-pwa-update-blocked]',
    )
  )
    return true;
  return Array.from(
    document.querySelectorAll<HTMLInputElement>("[data-pwa-watch-form] input"),
  ).some((input) => input.value !== input.defaultValue);
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [install, setInstall] = useState(initialInstall);
  const [online, setOnline] = useState(true);
  const [reconnected, setReconnected] = useState(false);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [activeUpdate, setActiveUpdate] = useState(false);
  const [applying, setApplying] = useState(false);
  const [postponed, setPostponed] = useState(false);
  const [updateMessage, setUpdateMessage] = useState("");
  const requested = useRef(false);
  const deadline = useRef<number | undefined>(undefined);
  const registration = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const standalone = matchMedia("(display-mode: standalone)");
    const ios =
      /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const platform = ios
      ? "ios"
      : /Android/i.test(navigator.userAgent)
        ? "android"
        : /Edg\//i.test(navigator.userAgent)
          ? "edge"
          : "desktop";
    const status = () =>
      setInstall((previous) => ({
        ...previous,
        installed:
          previous.installed ||
          standalone.matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone ===
            true,
        secure: window.isSecureContext,
        platform,
      }));
    const offer = (event: Event) => {
      event.preventDefault();
      setInstall((previous) => ({
        ...previous,
        prompt: event as InstallPrompt,
      }));
    };
    const installed = () =>
      setInstall((previous) => ({
        ...previous,
        installed: true,
        prompt: null,
      }));
    status();
    standalone.addEventListener("change", status);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    return () => {
      standalone.removeEventListener("change", status);
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const offline = () => {
      window.clearTimeout(timer);
      setOnline(false);
      setReconnected(false);
    };
    const connected = () => {
      setOnline(true);
      setReconnected(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setReconnected(false), 5000);
    };
    setOnline(navigator.onLine);
    window.addEventListener("offline", offline);
    window.addEventListener("online", connected);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", connected);
    };
  }, []);

  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !window.isSecureContext ||
      !("serviceWorker" in navigator)
    )
      return;
    const workers = navigator.serviceWorker;
    let active = true;
    let current = workers.controller;
    let installing: ServiceWorker | null = null;
    const syncWaiting = () => {
      if (active) setWaiting(registration.current?.waiting ?? null);
    };
    const trackInstall = () => {
      installing?.removeEventListener("statechange", syncWaiting);
      installing = registration.current?.installing ?? null;
      installing?.addEventListener("statechange", syncWaiting);
      syncWaiting();
    };
    const check = () => {
      if (!document.hidden && navigator.onLine) {
        void registration.current
          ?.update()
          .then(syncWaiting)
          .catch(() => {});
      }
    };
    const changed = () => {
      const next = workers.controller;
      const previous = current;
      current = next;
      if (!next || next === previous || (!previous && !requested.current))
        return;
      window.clearTimeout(deadline.current);
      setApplying(false);
      setWaiting(null);
      setActiveUpdate(true);
      if (!requested.current) return;
      requested.current = false;
      if (updateBlocked() || !navigator.onLine) {
        setUpdateMessage("请先完成当前操作，联网后再更新。");
        return;
      }
      location.reload();
    };
    workers.addEventListener("controllerchange", changed);
    void workers
      .register("/sw.js", { updateViaCache: "none" })
      .then((entry) => {
        if (!active) return;
        registration.current = entry;
        entry.addEventListener("updatefound", trackInstall);
        trackInstall();
      })
      .catch(() => {
        // The browser can still use FlowDay if worker registration fails.
      });
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearTimeout(deadline.current);
      workers.removeEventListener("controllerchange", changed);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
      registration.current?.removeEventListener("updatefound", trackInstall);
      installing?.removeEventListener("statechange", syncWaiting);
      registration.current = null;
    };
  }, []);

  function applyUpdate() {
    if (updateBlocked()) {
      setUpdateMessage("请先保存或结束当前操作，再更新。");
      return;
    }
    if (!navigator.onLine) {
      setUpdateMessage("联网后即可更新。");
      return;
    }
    const candidate = registration.current?.waiting;
    if (!candidate && activeUpdate) {
      location.reload();
      return;
    }
    if (!candidate) {
      setUpdateMessage("正在检查更新，请稍后重试。");
      void registration.current?.update().catch(() => {});
      return;
    }
    requested.current = true;
    setApplying(true);
    setUpdateMessage("");
    const failed = () => {
      requested.current = false;
      setApplying(false);
      setUpdateMessage("更新未完成，可以重试。");
    };
    deadline.current = window.setTimeout(failed, 12_000);
    try {
      candidate.postMessage({ type: "FLOWDAY_ACTIVATE_UPDATE" });
    } catch {
      window.clearTimeout(deadline.current);
      failed();
    }
  }

  async function requestInstall() {
    const event = install.prompt;
    if (!event) return false;
    setInstall((previous) => ({ ...previous, prompt: null }));
    try {
      await event.prompt();
      return true;
    } catch {
      return false;
    }
  }
  const updateNotice =
    (waiting || activeUpdate || updateMessage) && online ? (
      <aside className="pwa-update" aria-label="应用更新">
        <RefreshCw size={17} aria-hidden="true" />
        <span role="status">{updateMessage || "FlowDay 有新版本"}</span>
        <button
          className="pwa-refresh"
          type="button"
          disabled={applying}
          onClick={applyUpdate}
        >
          {applying ? "更新中…" : "更新"}
        </button>
        {!postponed && !applying && (
          <button
            type="button"
            className="pwa-later"
            aria-label="稍后更新"
            title="稍后更新"
            onClick={() => setPostponed(true)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </aside>
    ) : null;
  return (
    <InstallContext.Provider
      value={{
        ...install,
        requestInstall,
        postponedUpdate: postponed ? updateNotice : null,
      }}
    >
      {!postponed && updateNotice && (
        <div className="pwa-update-bar">{updateNotice}</div>
      )}
      {(!online || reconnected) && (
        <div
          className="pwa-network"
          data-offline={!online || undefined}
          role="status"
        >
          {online ? (
            <Wifi size={15} aria-hidden="true" />
          ) : (
            <WifiOff size={15} aria-hidden="true" />
          )}
          {online ? "网络已恢复" : "当前离线"}
        </div>
      )}
      {children}
    </InstallContext.Provider>
  );
}

export function InstallFlowDay() {
  const {
    installed,
    prompt,
    platform,
    secure,
    requestInstall,
    postponedUpdate,
  } = useContext(InstallContext);
  const [showInstructions, setShowInstructions] = useState(false);
  const guideId = useId();
  const guides = {
    ios: [
      "用 Safari 打开 FlowDay，点分享按钮。",
      "选择「添加到主屏幕」。若看到「作为网页 App 打开」，请开启后点「添加」。",
    ],
    android: [
      "用 Chrome 打开 FlowDay，点右上角菜单。",
      "选择「添加到主屏幕」，再点「安装」。",
    ],
    edge: [
      "点 Edge 地址栏的应用安装图标，也可以从菜单进入「更多工具」中的「应用」。",
      "选择安装 FlowDay，并确认。",
    ],
    desktop: [
      "用 Chrome 或 Edge 打开 FlowDay。",
      "点地址栏右侧的安装图标，按提示完成安装。",
    ],
  };
  return (
    <section className="panel pwa-install" aria-label="FlowDay 应用">
      <div className="pwa-install-row">
        <Image
          unoptimized
          src="/pwa/icon-192.png"
          width={46}
          height={46}
          alt=""
        />
        <h2>{installed ? "FlowDay" : "安装 FlowDay"}</h2>
        {installed ? (
          <span className="pwa-installed" role="status">
            <Check size={16} aria-hidden="true" />
            已安装
          </span>
        ) : prompt ? (
          <button
            type="button"
            className="button primary"
            onClick={async () => {
              if (!(await requestInstall())) setShowInstructions(true);
            }}
          >
            <Download size={16} aria-hidden="true" />
            安装应用
          </button>
        ) : (
          <button
            type="button"
            className="button secondary pwa-guide-toggle"
            aria-expanded={showInstructions}
            aria-controls={guideId}
            onClick={() => setShowInstructions(!showInstructions)}
          >
            {showInstructions ? "收起指引" : "查看安装方式"}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {!installed && !prompt && (
        <div id={guideId} className="pwa-guide" hidden={!showInstructions}>
          {secure ? (
            <ol>
              {guides[platform].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : (
            <p>请通过 HTTPS 打开 FlowDay 后安装。</p>
          )}
        </div>
      )}
      {postponedUpdate}
    </section>
  );
}
