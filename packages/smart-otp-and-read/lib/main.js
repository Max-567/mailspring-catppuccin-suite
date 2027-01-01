
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });

const MailspringExports = require("mailspring-exports");
const React = MailspringExports.React || require("react");
const {
  ComponentRegistry,
  WorkspaceStore,
  DatabaseStore,
  AccountStore,
  FocusedPerspectiveStore,
  FocusedContentStore,
  Actions,
  Thread,
  Message,
  ChangeUnreadTask,
} = MailspringExports;

function stripHtmlSimple(html) {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractOtpCode(subject, textOrHtml) {
  const combined = (subject || "") + " " + stripHtmlSimple(textOrHtml);
  const patterns = [
    /(?:验证码|校验码|动态码|安全码|一次性密码|确认码)[^\dA-Za-z]{0,12}(\d{4,8})\b/i,
    /(?:verification code|security code|login code|one-time code|passcode|otp|use code|your code is)[^\dA-Za-z]{0,15}(\d{4,8})\b/i,
    /\bcode[:\s]+(\d{4,8})\b/i,
    /^(\d{6})\s+(?:是你的|is your)/i,
  ];
  for (const re of patterns) {
    const m = combined.match(re);
    if (m && m[1]) {
      if (/^(19|20)\d{2}$/.test(m[1]) && !/code|验证码/i.test(m[0])) continue;
      return m[1];
    }
  }
  return null;
}

// 智能提取邮件中的核心验证/确认/激活链接（排除退订、隐私政策、社交媒体链接）
function extractVerifyLink(bodyHtml) {
  if (!bodyHtml || typeof DOMParser === "undefined") return null;
  try {
    const doc = new DOMParser().parseFromString(bodyHtml, "text/html");
    const anchors = Array.from(doc.querySelectorAll("a[href]"));
    const excludeHref = /unsubscribe|optout|opt-out|privacy|terms|policy|help\.|support\.|mailto:|twitter\.com|x\.com|facebook\.com|instagram\.com|linkedin\.com|youtube\.com|apple\.com\/legal/i;
    const excludeText = /unsubscribe|退订|取消订阅|隐私|条款|privacy|terms|help|support|contact us/i;
    const strongText = /verify|get verified|confirm|activate|continue|sign in|log in|reset password|approve|accept|check activity|验证|立即验证|点击验证|确认|激活|登录|重置密码|前往/i;
    const strongHref = /verify|verification|confirm|activate|sheerid|token=|magic|auth|reset|approve|student/i;

    let best = null;
    let bestScore = 0;

    for (const a of anchors) {
      const href = (a.getAttribute("href") || "").trim();
      if (!/^https?:\/\//i.test(href)) continue;
      const text = (a.textContent || "").replace(/\s+/g, " ").trim();
      if (excludeHref.test(href) || excludeText.test(text)) continue;

      let score = 0;
      if (strongText.test(text)) score += 6;
      if (strongHref.test(href)) score += 5;
      // 按钮样式的链接通常更可能是主操作链接
      const style = (a.getAttribute("style") || "").toLowerCase();
      if (style.includes("background") || style.includes("padding")) score += 2;
      if (text.length >= 3 && text.length <= 48) score += 1;

      if (score > bestScore && score >= 5) {
        bestScore = score;
        best = { href, label: text.slice(0, 24) || "验证链接" };
      }
    }
    return best;
  } catch (e) {
    return null;
  }
}

function copyToClipboard(text) {
  try {
    const { clipboard } = require("electron");
    clipboard.writeText(text);
  } catch (e) {
    if (navigator.clipboard) navigator.clipboard.writeText(text);
  }
}

// 自动根据邮箱类型与账号顺序分配 Catppuccin Mocha 专属颜色与简短标签
const ACCOUNT_PALETTE = [
  { color: "#89b4fa", bg: "rgba(137,180,250,0.18)" }, // Blue
  { color: "#a6e3a1", bg: "rgba(166,227,161,0.18)" }, // Green
  { color: "#cba6f7", bg: "rgba(203,166,247,0.20)" }, // Mauve
  { color: "#fab387", bg: "rgba(250,179,135,0.20)" }, // Peach
  { color: "#94e2d5", bg: "rgba(148,226,213,0.18)" }, // Teal
  { color: "#f38ba8", bg: "rgba(243,139,168,0.18)" }, // Red
];

function getAccountBadgeInfo(accountId) {
  const acc = AccountStore.accountForId(accountId);
  if (!acc) return null;
  const email = (acc.emailAddress || "").toLowerCase();
  const [localPart, domain] = email.split("@");
  const allAccounts = (AccountStore.accounts && AccountStore.accounts()) || [];
  const idx = Math.max(0, allAccounts.findIndex((a) => a.id === accountId));

  let label = (localPart || "Mail").slice(0, 6);
  let palette = ACCOUNT_PALETTE[idx % ACCOUNT_PALETTE.length];

  if (domain && domain.includes("qq.com")) {
    label = "QQ";
    palette = ACCOUNT_PALETTE[3];
  } else if (domain && (domain.includes("outlook.") || domain.includes("hotmail.") || domain.includes("live."))) {
    label = "Outlook";
    palette = ACCOUNT_PALETTE[2];
  } else if (domain && domain.includes("gmail.com")) {
    const gmails = allAccounts.filter((a) => (a.emailAddress || "").toLowerCase().includes("gmail.com"));
    const gIdx = gmails.findIndex((a) => a.id === accountId);
    label = gmails.length > 1 ? (gIdx <= 0 ? "G-主" : "G-副" + gIdx) : "Gmail";
  } else if (domain && domain.includes("icloud.com")) {
    label = "iCloud";
    palette = ACCOUNT_PALETTE[4];
  }
  return { label, color: palette.color, bg: palette.bg };
}

// 列表行增强：彩色邮箱标签 + 验证码直拷胶囊
class ThreadBadges extends React.Component {
  constructor(props) {
    super(props);
    this.state = { copied: false };
  }

  render() {
    const thread = this.props.thread;
    if (!thread) return null;
    const accInfo = getAccountBadgeInfo(thread.accountId);
    const otp = extractOtpCode(thread.subject, thread.snippet);

    return React.createElement(
      "span",
      {
        style: {
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          marginRight: "6px",
          flexShrink: 0,
        },
      },
      accInfo
        ? React.createElement(
            "span",
            {
              title: "所属邮箱",
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "1px 6px",
                borderRadius: "999px",
                fontSize: "10.5px",
                fontWeight: 600,
                lineHeight: "15px",
                background: accInfo.bg,
                color: accInfo.color,
                border: "1px solid " + accInfo.color + "55",
              },
            },
            React.createElement("span", {
              style: {
                width: "5px",
                height: "5px",
                borderRadius: "50%",
                background: accInfo.color,
                display: "inline-block",
              },
            }),
            accInfo.label
          )
        : null,
      otp
        ? React.createElement(
            "span",
            {
              className: "smart-otp-pill",
              "data-otp": otp,
              title: "点击直接复制验证码 " + otp + "（不打开邮件）",
              onMouseDown: (e) => {
                e.stopPropagation();
                e.preventDefault();
                if (e.nativeEvent && e.nativeEvent.stopImmediatePropagation) {
                  e.nativeEvent.stopImmediatePropagation();
                }
                copyToClipboard(otp);
                this.setState({ copied: true });
                setTimeout(() => this.setState({ copied: false }), 1500);
              },
              onMouseUp: (e) => {
                e.stopPropagation();
                e.preventDefault();
              },
              onClick: (e) => {
                e.stopPropagation();
                e.preventDefault();
                if (e.nativeEvent && e.nativeEvent.stopImmediatePropagation) {
                  e.nativeEvent.stopImmediatePropagation();
                }
              },
              style: {
                display: "inline-flex",
                alignItems: "center",
                padding: "1px 6px",
                borderRadius: "999px",
                fontSize: "11px",
                fontWeight: 700,
                fontFamily: "Consolas, monospace",
                lineHeight: "15px",
                cursor: "pointer",
                background: this.state.copied ? "rgba(166,227,161,0.28)" : "rgba(249,226,175,0.18)",
                color: this.state.copied ? "#a6e3a1" : "#f9e2af",
                border: this.state.copied ? "1px solid #a6e3a188" : "1px solid #f9e2af66",
              },
            },
            this.state.copied ? "✓ 已复制" : "🔑 " + otp
          )
        : null
    );
  }
}
ThreadBadges.displayName = "ThreadBadges";

// 免费 Google Translate 接口
async function translateText(text) {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t";
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: "q=" + encodeURIComponent(text),
  });
  if (!resp.ok) throw new Error("HTTP " + resp.status);
  const data = await resp.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    return data[0].map((seg) => (seg && seg[0]) || "").join("");
  }
  return text;
}

async function translateBatch(texts) {
  if (!texts.length) return [];
  const results = new Array(texts.length);
  const BATCH_MAX_CHARS = 1600;
  const BATCH_MAX_ITEMS = 25;

  const batches = [];
  let curIndices = [];
  let curTexts = [];
  let curLen = 0;

  for (let i = 0; i < texts.length; i++) {
    const clean = texts[i].replace(/\r?\n+/g, " ").trim();
    if (
      curTexts.length >= BATCH_MAX_ITEMS ||
      (curLen + clean.length + 2 > BATCH_MAX_CHARS && curTexts.length > 0)
    ) {
      batches.push({ indices: curIndices, items: curTexts });
      curIndices = [];
      curTexts = [];
      curLen = 0;
    }
    curIndices.push(i);
    curTexts.push(clean);
    curLen += clean.length + 2;
  }
  if (curTexts.length > 0) {
    batches.push({ indices: curIndices, items: curTexts });
  }

  await Promise.all(
    batches.map(async ({ indices, items }) => {
      if (items.length === 1) {
        results[indices[0]] = await translateText(items[0]);
        return;
      }
      const joined = items.join("\n");
      const translated = await translateText(joined);
      const parts = translated.split(/\r?\n/);
      if (parts.length === items.length) {
        for (let k = 0; k < items.length; k++) {
          results[indices[k]] = parts[k].trim();
        }
      } else {
        const singles = await Promise.all(items.map((t) => translateText(t)));
        for (let k = 0; k < items.length; k++) {
          results[indices[k]] = singles[k].trim();
        }
      }
    })
  );

  return results;
}

function collectTranslatableNodes(rootDoc) {
  if (!rootDoc || !rootDoc.body) return [];
  const walker = rootDoc.createTreeWalker(rootDoc.body, NodeFilter.SHOW_TEXT, null);
  const nodes = [];
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent) continue;
    const tag = parent.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "CODE" || tag === "PRE") {
      continue;
    }
    const raw = node.nodeValue;
    if (!raw) continue;
    const trimmed = raw.trim();
    if (trimmed.length < 2) continue;
    if (!/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u3040-\u30FF\uAC00-\uD7AF]/.test(trimmed)) continue;
    if (/^https?:\/\/\S+$/i.test(trimmed)) continue;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) continue;
    nodes.push(node);
  }
  return nodes;
}

const inPlaceState = {
  threadId: null,
  loading: false,
  translated: false,
  originals: new Map(),
  translatedCache: new Map(),
  subjectEl: null,
  subjectOrig: "",
  subjectZh: "",
  listeners: new Set(),
  notify() {
    this.listeners.forEach((fn) => {
      try { fn(); } catch (_) {}
    });
  },
  reset(newThreadId) {
    this.threadId = newThreadId;
    this.loading = false;
    this.translated = false;
    this.originals.clear();
    this.translatedCache.clear();
    this.subjectEl = null;
    this.subjectOrig = "";
    this.subjectZh = "";
    this.notify();
  },
};

// 正文顶部统一智能横幅：同时支持「🔑 验证码一键复制」和「🔗 核心验证链接一键复制」
class SmartActionBanner extends React.Component {
  constructor(props) {
    super(props);
    this.state = { copiedCode: false, copiedLink: false };
  }

  render() {
    const msg = this.props.message;
    if (!msg) return null;
    const code = extractOtpCode(msg.subject, msg.body);
    const linkInfo = extractVerifyLink(msg.body);
    if (!code && !linkInfo) return null;

    return React.createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
          padding: "8px 14px",
          margin: "8px 16px 4px 16px",
          borderRadius: "10px",
          background: "linear-gradient(135deg, rgba(203,166,247,0.20), rgba(137,180,250,0.14))",
          border: "1px solid rgba(203,166,247,0.42)",
          color: "#cdd6f4",
          fontSize: "13px",
        },
      },
      React.createElement(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" } },
        code
          ? React.createElement(
              "span",
              null,
              "🔑 验证码：",
              React.createElement(
                "strong",
                {
                  style: {
                    fontSize: "16px",
                    letterSpacing: "2px",
                    marginLeft: "4px",
                    color: "#f9e2af",
                    fontFamily: "Consolas, monospace",
                  },
                },
                code
              )
            )
          : React.createElement(
              "span",
              { style: { color: "#bac2de", fontSize: "12.5px" } },
              "🔗 检测到核心验证链接（",
              linkInfo.label,
              "）"
            )
      ),
      React.createElement(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "8px" } },
        code
          ? React.createElement(
              "button",
              {
                onClick: () => {
                  copyToClipboard(code);
                  this.setState({ copiedCode: true });
                  setTimeout(() => this.setState({ copiedCode: false }), 1800);
                },
                style: {
                  cursor: "pointer",
                  padding: "4px 12px",
                  borderRadius: "8px",
                  border: "1px solid rgba(249,226,175,0.48)",
                  background: this.state.copiedCode ? "rgba(166,227,161,0.34)" : "rgba(249,226,175,0.22)",
                  color: this.state.copiedCode ? "#a6e3a1" : "#f9e2af",
                  fontSize: "12px",
                  fontWeight: 600,
                },
              },
              this.state.copiedCode ? "✓ 验证码已复制" : "复制验证码"
            )
          : null,
        linkInfo
          ? React.createElement(
              "button",
              {
                title: linkInfo.href,
                onClick: () => {
                  copyToClipboard(linkInfo.href);
                  this.setState({ copiedLink: true });
                  setTimeout(() => this.setState({ copiedLink: false }), 1800);
                },
                style: {
                  cursor: "pointer",
                  padding: "4px 12px",
                  borderRadius: "8px",
                  border: "1px solid rgba(137,180,250,0.5)",
                  background: this.state.copiedLink ? "rgba(166,227,161,0.34)" : "rgba(137,180,250,0.24)",
                  color: this.state.copiedLink ? "#a6e3a1" : "#89b4fa",
                  fontSize: "12px",
                  fontWeight: 600,
                },
              },
              this.state.copiedLink ? "✓ 链接已复制" : "🔗 复制验证链接"
            )
          : null
      )
    );
  }
}
SmartActionBanner.displayName = "SmartActionBanner";

class TranslateEmailButton extends React.Component {
  constructor(props) {
    super(props);
    this._onUpdate = () => this.forceUpdate();
    this.handleClick = this.handleClick.bind(this);
  }

  componentDidMount() {
    inPlaceState.listeners.add(this._onUpdate);
    this._unsubFocus = FocusedContentStore.listen(() => {
      const th = FocusedContentStore.focused("thread");
      const newId = th ? th.id : null;
      if (newId !== inPlaceState.threadId) {
        inPlaceState.reset(newId);
      }
    });
  }

  componentWillUnmount() {
    inPlaceState.listeners.delete(this._onUpdate);
    if (this._unsubFocus) this._unsubFocus();
  }

  async handleClick() {
    const thread = FocusedContentStore.focused("thread");
    if (!thread || inPlaceState.loading) return;

    if (inPlaceState.threadId === thread.id && inPlaceState.translated) {
      inPlaceState.originals.forEach((origVal, node) => {
        try { node.nodeValue = origVal; } catch (_) {}
      });
      if (inPlaceState.subjectEl && inPlaceState.subjectOrig) {
        inPlaceState.subjectEl.textContent = inPlaceState.subjectOrig;
      }
      inPlaceState.translated = false;
      inPlaceState.notify();
      return;
    }

    if (inPlaceState.threadId === thread.id && inPlaceState.translatedCache.size > 0) {
      inPlaceState.translatedCache.forEach((zhVal, node) => {
        try { node.nodeValue = zhVal; } catch (_) {}
      });
      if (inPlaceState.subjectEl && inPlaceState.subjectZh) {
        inPlaceState.subjectEl.textContent = inPlaceState.subjectZh;
      }
      inPlaceState.translated = true;
      inPlaceState.notify();
      return;
    }

    inPlaceState.threadId = thread.id;
    inPlaceState.loading = true;
    inPlaceState.notify();

    try {
      const iframes = Array.from(document.querySelectorAll("#message-list iframe"));
      const allNodes = [];
      for (const iframe of iframes) {
        try {
          if (iframe.contentDocument) {
            allNodes.push(...collectTranslatableNodes(iframe.contentDocument));
          }
        } catch (_) {}
      }

      const subjectEl = document.querySelector("#message-list .message-subject");
      const subjectOrig = subjectEl ? (subjectEl.textContent || "").trim() : "";

      const textsToTranslate = allNodes.map((n) => n.nodeValue.trim());
      if (subjectOrig && /[A-Za-z]/.test(subjectOrig)) {
        textsToTranslate.push(subjectOrig);
      }

      const translatedList = await translateBatch(textsToTranslate);

      for (let i = 0; i < allNodes.length; i++) {
        const node = allNodes[i];
        const orig = node.nodeValue;
        const lead = (orig.match(/^\s*/) || [""])[0];
        const trail = (orig.match(/\s*$/) || [""])[0];
        const zh = lead + (translatedList[i] || orig.trim()) + trail;
        inPlaceState.originals.set(node, orig);
        inPlaceState.translatedCache.set(node, zh);
        node.nodeValue = zh;
      }

      if (subjectOrig && /[A-Za-z]/.test(subjectOrig) && subjectEl) {
        const subZh = translatedList[allNodes.length] || subjectOrig;
        inPlaceState.subjectEl = subjectEl;
        inPlaceState.subjectOrig = subjectOrig;
        inPlaceState.subjectZh = subZh;
        subjectEl.textContent = subZh;
      }

      inPlaceState.loading = false;
      inPlaceState.translated = true;
      inPlaceState.notify();
    } catch (err) {
      console.error("In-place translate error:", err);
      inPlaceState.loading = false;
      inPlaceState.notify();
    }
  }

  render() {
    const thread = FocusedContentStore.focused("thread");
    if (!thread) return null;

    const isTranslated = inPlaceState.threadId === thread.id && inPlaceState.translated;
    const isLoading = inPlaceState.threadId === thread.id && inPlaceState.loading;

    return React.createElement(
      "div",
      { className: "smart-translate-btn-wrap" },
      React.createElement(
        "button",
        {
          className: "btn btn-toolbar",
          title: isTranslated ? "恢复邮件原文" : "直接将邮件内容原位翻译为简体中文",
          onClick: this.handleClick,
          style: {
            padding: "0 11px",
            height: "26px",
            borderRadius: "8px",
            background: isTranslated ? "rgba(137, 180, 250, 0.28)" : "rgba(203, 166, 247, 0.22)",
            border: isTranslated ? "1px solid rgba(137, 180, 250, 0.55)" : "1px solid rgba(203, 166, 247, 0.42)",
            color: "#cdd6f4",
            fontSize: "12px",
            fontWeight: 500,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            whiteSpace: "nowrap",
          },
        },
        isLoading ? "🌐 翻译中..." : isTranslated ? "🌐 显示原文" : "🌐 翻译中文"
      )
    );
  }
}
TranslateEmailButton.displayName = "TranslateEmailButton";

const OTP_FILTER_QUERY = "验证码 OR code OR verify OR verification OR OTP OR SheerID";

// 顶栏工具组：「🔑 仅验证码」过滤开关 + 「✓ 全部已读」
class ToolbarQuickControls extends React.Component {
  constructor(props) {
    super(props);
    this.state = { busy: false, done: false, otpOnly: false };
    this.handleMarkAllRead = this.handleMarkAllRead.bind(this);
    this.handleToggleOtpFilter = this.handleToggleOtpFilter.bind(this);
  }

  componentDidMount() {
    this._unsubPersp = FocusedPerspectiveStore.listen(() => {
      const p = FocusedPerspectiveStore.current();
      const q = (p && p.searchQuery) || "";
      const isOtp = q === OTP_FILTER_QUERY;
      if (isOtp !== this.state.otpOnly) {
        this.setState({ otpOnly: isOtp });
      }
    });
  }

  componentWillUnmount() {
    if (this._unsubPersp) this._unsubPersp();
  }

  handleToggleOtpFilter() {
    if (this.state.otpOnly) {
      Actions.searchQuerySubmitted("");
      this.setState({ otpOnly: false });
    } else {
      Actions.searchQuerySubmitted(OTP_FILTER_QUERY);
      this.setState({ otpOnly: true });
    }
  }

  async handleMarkAllRead() {
    if (this.state.busy) return;
    this.setState({ busy: true });
    try {
      const perspective = FocusedPerspectiveStore.current();
      const accountIds = (perspective && perspective.accountIds) || [];
      let query = DatabaseStore.findAll(Thread).where({ unread: true }).limit(500);
      if (accountIds.length > 0) {
        query = query.where({ accountId: accountIds });
      }
      const unreadThreads = await query;
      if (unreadThreads && unreadThreads.length > 0) {
        const task = new ChangeUnreadTask({
          threads: unreadThreads,
          unread: false,
          source: "Mark All Read Button",
        });
        Actions.queueTask(task);
      }
      this.setState({ busy: false, done: true });
      setTimeout(() => this.setState({ done: false }), 1600);
    } catch (e) {
      console.error("MarkAllRead error:", e);
      this.setState({ busy: false });
    }
  }

  render() {
    return React.createElement(
      "div",
      {
        style: {
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          marginLeft: "8px",
        },
      },
      React.createElement(
        "button",
        {
          className: "btn btn-toolbar",
          title: this.state.otpOnly ? "点击恢复显示全部邮件" : "一键只看验证码与账号验证类邮件",
          onClick: this.handleToggleOtpFilter,
          style: {
            padding: "0 10px",
            height: "26px",
            borderRadius: "8px",
            background: this.state.otpOnly ? "rgba(249,226,175,0.28)" : "rgba(49,50,68,0.65)",
            border: this.state.otpOnly ? "1px solid rgba(249,226,175,0.65)" : "1px solid rgba(205,214,244,0.16)",
            color: this.state.otpOnly ? "#f9e2af" : "#cdd6f4",
            fontSize: "12px",
            fontWeight: this.state.otpOnly ? 600 : 400,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            whiteSpace: "nowrap",
          },
        },
        this.state.otpOnly ? "🔑 全部邮件" : "🔑 仅验证码"
      ),
      React.createElement(
        "button",
        {
          className: "btn btn-toolbar",
          title: "将当前所有未读邮件一键标为已读",
          onClick: this.handleMarkAllRead,
          style: {
            padding: "0 10px",
            height: "26px",
            borderRadius: "8px",
            background: this.state.done ? "rgba(166,227,161,0.28)" : "rgba(203,166,247,0.20)",
            border: this.state.done ? "1px solid rgba(166,227,161,0.5)" : "1px solid rgba(203,166,247,0.38)",
            color: "#cdd6f4",
            fontSize: "12px",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            whiteSpace: "nowrap",
          },
        },
        this.state.done ? "✓ 已全部已读" : this.state.busy ? "处理中..." : "✓ 全部已读"
      )
    );
  }
}
ToolbarQuickControls.displayName = "ToolbarQuickControls";

// ===== 后台新验证码自动复制进剪贴板（直接 Ctrl+V！） =====
let _pluginStartSec = Math.floor(Date.now() / 1000);
const _autoCopiedIds = new Set();
let _unsubAutoOtp = null;

function handleDbChangeForAutoOtp(change) {
  if (!change || change.type !== "persist" || !Array.isArray(change.objects)) return;
  if (change.objectClass !== Message.name && change.objectClass !== Thread.name) return;

  const nowSec = Math.floor(Date.now() / 1000);
  for (const obj of change.objects) {
    if (!obj || !obj.id || !obj.unread) continue;
    if (_autoCopiedIds.has(obj.id)) continue;

    // 仅处理启动后新到达且在最近 120 秒内的未读新邮件（避免重启时误覆写剪贴板）
    let ts = 0;
    if (obj.date instanceof Date) ts = Math.floor(obj.date.getTime() / 1000);
    else if (typeof obj.date === "number") ts = obj.date;
    else if (obj.lastMessageReceivedTimestamp instanceof Date) ts = Math.floor(obj.lastMessageReceivedTimestamp.getTime() / 1000);
    else if (typeof obj.lastMessageReceivedTimestamp === "number") ts = obj.lastMessageReceivedTimestamp;

    if (!ts || ts < _pluginStartSec - 10 || nowSec - ts > 180) continue;

    const code = extractOtpCode(obj.subject, obj.body || obj.snippet || "");
    if (!code) continue;

    _autoCopiedIds.add(obj.id);
    if (obj.threadId) _autoCopiedIds.add(obj.threadId);

    copyToClipboard(code);
    try {
      const fromName =
        (obj.from && obj.from[0] && (obj.from[0].name || obj.from[0].email)) ||
        (obj.participants && obj.participants[0] && (obj.participants[0].name || obj.participants[0].email)) ||
        "新邮件";
      new Notification("🔑 验证码已自动复制：" + code, {
        body: "来自 " + fromName + " — 直接按 Ctrl+V 粘贴即可",
      });
    } catch (_) {}
  }
}

function collapseOpenEmail() {
  try {
    Actions.setFocus({ collection: "thread", item: null });
    Actions.setCursorPosition({ collection: "thread", item: null });
  } catch (err) {
    console.error("Collapse email error:", err);
  }
}


// 捕获阶段拦截列表里的验证码胶囊点击：直接复制，绝不触发外层列表打开邮件
function handleOtpPillCapture(e) {
  const pill = e.target && e.target.closest ? e.target.closest(".smart-otp-pill") : null;
  if (!pill) return;
  e.stopPropagation();
  e.preventDefault();
  if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  if (e.type === "mousedown") {
    const code = pill.getAttribute("data-otp");
    if (code) {
      copyToClipboard(code);
      const origText = pill.textContent;
      pill.textContent = "✓ 已复制";
      pill.style.background = "rgba(166,227,161,0.32)";
      pill.style.color = "#a6e3a1";
      pill.style.borderColor = "#a6e3a199";
      setTimeout(() => {
        pill.textContent = origText;
        pill.style.background = "rgba(249,226,175,0.18)";
        pill.style.color = "#f9e2af";
        pill.style.borderColor = "#f9e2af66";
      }, 1500);
    }
  }
}

function handleSidebarEmptyClick(e) {
  const target = e.target;
  if (!target || !target.closest) return;
  const inSidebar = target.closest(".account-sidebar, .column-RootSidebar, .nav-rail");
  if (!inSidebar) return;

  // 点到展开/折叠小三角、设置按钮或输入框时不干预
  if (target.closest(".disclosure-triangle, .heading, button, a, input, .add-item-button, .collapse-button, .nav-rail-item")) {
    return;
  }

  // 点到「收件箱」或当前已选中的文件夹项 -> 收起右侧打开的邮件回到图一
  const clickedItem = target.closest(".item");
  if (clickedItem) {
    const isSelected = clickedItem.classList.contains("selected");
    const txt = (clickedItem.textContent || "").trim();
    const isInbox = txt.startsWith("收件箱") || txt.toLowerCase().startsWith("inbox");
    if (isSelected || isInbox) {
      setTimeout(collapseOpenEmail, 30);
    }
    return;
  }

  // 点到左侧空白区域 -> 直接收起右侧打开的邮件
  collapseOpenEmail();
}

function handleGlobalKeyDown(e) {
  if (e.key !== "Escape") return;
  const tag = (e.target && e.target.tagName) || "";
  if (tag === "INPUT" || tag === "TEXTAREA" || (e.target && e.target.isContentEditable)) return;
  if (FocusedContentStore.focused("thread")) {
    collapseOpenEmail();
  }
}

let _unsubOpenClass = null;
function syncOpenThreadClass() {
  const th = FocusedContentStore.focused("thread");
  if (th) {
    document.body.classList.add("has-open-thread");
  } else {
    document.body.classList.remove("has-open-thread");
  }
  setTimeout(() => window.dispatchEvent(new Event("resize")), 20);
}


// ===== 高亮系统托盘图标（解决 Windows 暗色托盘下原版灰色图标看不清的问题） =====
let _unsubBrightTray = null;
function applyBrightTrayIcon() {
  try {
    const path = require("path");
    const { ipcRenderer } = require("electron");
    const BadgeStore = MailspringExports.BadgeStore;
    const unread = (BadgeStore && BadgeStore.total && BadgeStore.total()) || 0;
    const unreadStr = unread > 0 ? String(unread) : "";
    const iconName = unread > 0 ? "tray-unread.ico" : "tray-bright.ico";
    const iconPath = path.join(__dirname, "..", "assets", iconName);
    ipcRenderer.send("update-system-tray", iconPath, unreadStr);
  } catch (err) {
    console.error("Bright tray icon error:", err);
  }
}
function scheduleBrightTrayIcon() {
  setTimeout(applyBrightTrayIcon, 80);
  setTimeout(applyBrightTrayIcon, 400);
}

exports.activate = function activate() {
  scheduleBrightTrayIcon();
  if (MailspringExports.BadgeStore) { _unsubBrightTray = MailspringExports.BadgeStore.listen(scheduleBrightTrayIcon); }
  window.addEventListener("blur", scheduleBrightTrayIcon);
  window.addEventListener("focus", scheduleBrightTrayIcon);
  document.addEventListener("visibilitychange", scheduleBrightTrayIcon);
  _pluginStartSec = Math.floor(Date.now() / 1000);
  syncOpenThreadClass();
  _unsubOpenClass = FocusedContentStore.listen(syncOpenThreadClass);
  _unsubAutoOtp = DatabaseStore.listen(handleDbChangeForAutoOtp);
  ComponentRegistry.register(ThreadBadges, { role: "Thread:MailLabel" });
  ComponentRegistry.register(SmartActionBanner, { role: "message:BodyHeader" });
  ComponentRegistry.register(TranslateEmailButton, {
    location: WorkspaceStore.Location.MessageList.Toolbar,
  });
  ComponentRegistry.register(ToolbarQuickControls, {
    location: WorkspaceStore.Location.ThreadList.Toolbar,
  });
  document.addEventListener("mousedown", handleOtpPillCapture, true);
  document.addEventListener("click", handleOtpPillCapture, true);
  document.addEventListener("click", handleSidebarEmptyClick, true);
  document.addEventListener("keydown", handleGlobalKeyDown, true);
};

exports.serialize = function serialize() {};

exports.deactivate = function deactivate() {
  if (_unsubBrightTray) { _unsubBrightTray(); _unsubBrightTray = null; }
  window.removeEventListener("blur", scheduleBrightTrayIcon);
  window.removeEventListener("focus", scheduleBrightTrayIcon);
  document.removeEventListener("visibilitychange", scheduleBrightTrayIcon);
  if (_unsubOpenClass) { _unsubOpenClass(); _unsubOpenClass = null; }
  if (_unsubAutoOtp) { _unsubAutoOtp(); _unsubAutoOtp = null; }
  document.body.classList.remove("has-open-thread");
  ComponentRegistry.unregister(ThreadBadges);
  ComponentRegistry.unregister(SmartActionBanner);
  ComponentRegistry.unregister(TranslateEmailButton);
  ComponentRegistry.unregister(ToolbarQuickControls);
  document.removeEventListener("mousedown", handleOtpPillCapture, true);
  document.removeEventListener("click", handleOtpPillCapture, true);
  document.removeEventListener("click", handleSidebarEmptyClick, true);
  document.removeEventListener("keydown", handleGlobalKeyDown, true);
};
