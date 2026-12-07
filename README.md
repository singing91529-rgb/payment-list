# Payment Hub

Static payment methods website (HTML/CSS/Vanilla JS) for GitHub Pages.

## Features
- Responsive dark glassmorphism theme and animated hero
- Bank transfer cards, e-wallet QR cards, and USDT (TRC20)
- Live Taiwan date and clock (updates every second)\n- Search and favorites (browser localStorage)
- Fullscreen QR viewer and copy actions
- Personal Admin Mode: create, edit, and delete banks / e-wallets
- Upload JPG / PNG QR images (up to 1.5 MB per image)
- Export / import personal payment data as a JSON backup

## Personal data and privacy
Admin changes are stored in the current browser only. They do not modify the published source files and do not affect other visitors or devices. To move data to another browser, export a backup and import it there. Clearing this browser's site data may remove the personal records, so keep a backup.

The first time Admin Mode is opened, create a password of at least 8 characters. A PBKDF2-SHA-256 hash and random salt are stored in this browser; the password itself is not stored. This is only a client-side access barrier. GitHub Pages is a static host and has no server-side authentication, so this must not be treated as strong security against someone with access to the browser or its developer tools.

QR image data is stored locally in browser storage. Keep image files reasonably small; if browser storage becomes full, reduce image sizes and export a backup.

## Deploy
Upload `index.html`, `style.css`, `script.js`, `README.md`, and the `images/` folder to the GitHub repository root, then commit and push. GitHub Pages will publish the updated static site.

## Phase 4 enhancements
- Dark / light appearance toggle (saved per browser)
- Payment overview counters with count-up animation
- Bank monogram identity marks (generated from each bank name; not official trademark artwork)
- Admin operation history (last 50 local actions)
- Hide / show payment methods without deleting them
- Refined gradients, soft glows, and hover interactions

Operation history and theme preferences are stored locally in the current browser. Hidden payment methods remain in personal data and can be shown again from Admin Mode.


## Supabase shared backend

This build connects to the Payment Hub Supabase project using its publishable key (safe for browser use when paired with the RLS policies). It loads shared payment methods from `public.payment_methods`, reads QR images from the public `payment-qr` bucket, and uses Supabase Auth for administrator sign-in.

### Before publishing this build
1. Run `SUPABASE_SETUP.sql` in Supabase SQL Editor. This creates shared admin activity history, grants the required table privileges, and removes the unnecessary broad Storage SELECT policy.
2. Confirm the `payment_admins` row exists for the intended administrator account.
3. Confirm `payment_methods` contains the 12 seeded rows and `qr_image_path` values point to the uploaded files in `payment-qr`.
4. Keep the `payment-qr` bucket public so visitors can fetch QR image public URLs. Uploading, updating and deleting objects remain restricted by Storage policies.
5. Publish the files to GitHub Pages.

### Admin sign-in
Click Admin Mode and enter the email/password of the Supabase Auth user whose UID is present in `public.payment_admins`. The password is sent directly to Supabase Auth over HTTPS and is not stored in this site's localStorage. Signing out exits admin mode.

### Shared data behavior
Payment method creation, editing, deletion, and visibility changes are written to Supabase and are shared by all visitors. Theme preference and favorites remain browser-local. The QR upload control accepts JPG/PNG up to 1.5 MB.


## Bank logos and responsive card layout
- Bank logo assets are stored locally in `images/bank-logos/` as transparent PNG files.
- Logos are displayed beside each bank name, not below the QR code.
- Logo paths are local to the GitHub Pages site; no third-party image host is required.
- Mobile card layout reduces QR and logo sizes while preserving account/action readability.

\n## 新增：親友轉帳與匯率換算\n\n- 首頁新增「親友轉帳資料」及「匯率換算」入口。\n- 親友查詢使用 Auth 使用者 `payment-viewer@payment-hub.local`；訪客只輸入該使用者建立時設定的共用密碼。此登入狀態獨立儲存，不會覆蓋管理員工作階段。\n- 管理員登入後可在親友頁新增、編輯、刪除資料；資料庫 RLS 仍是最終權限控管。\n- 請先執行 `SUPABASE_PRIVATE_FEATURES.sql`，確認 Viewer UID 與 SQL 中的 UID 一致。\n- 匯率頁直接嘗試讀取台灣銀行當日 CSV；若瀏覽器跨網域政策阻擋，頁面會顯示無法取得資料，不會捏造匯率。\n

## 刷卡統計（管理模式）
- 管理銀行共用額度，手動輸入銀行總額度與目前已使用額度；同銀行多張卡共用同一筆額度。
- 管理信用卡名稱、末四碼、每月結帳日與最後繳款日。
- 管理單筆分期，依總金額、期數、起始月份及已繳期數計算每期金額、剩餘金額與預計到期月份。
- 每次儲存銀行額度時記錄當月額度快照，並可匯出 JSON 備份。
- 刷卡統計資料目前儲存在瀏覽器 localStorage，僅限該瀏覽器／裝置使用，不會自動同步至 Supabase 或其他裝置。

## 刷卡統計進階版（Supabase 雲端同步）

本版本新增管理員限定的刷卡統計功能，資料以 Supabase 為主，不使用 localStorage 作為正式資料來源。

### 啟用方式
1. 先將本 ZIP 部署至 GitHub Pages（保留原有 Supabase URL、Publishable Key 與既有管理員登入設定）。
2. 開啟 Supabase 專案的 SQL Editor，完整執行 `SUPABASE_CREDIT_STATS.sql` 一次，建立銀行、信用卡、額度歷史、帳單、分期及提醒資料表。
3. 重新整理網站，以既有管理員帳號登入管理模式，即可看到「刷卡統計」入口。
4. 新增銀行額度後，再新增信用卡；帳單及分期必須關聯到既有信用卡。

### 功能與資料規則
- 同一家銀行的多張卡共用一筆銀行額度，額度不按卡片重複加總。
- 已使用額度由管理員手動更新；每次更新會保存當月額度快照。
- 每月帳單獨立記錄帳單金額、到期日及已繳金額，支援部分繳款。
- 分期獨立記錄總額、期數、起始月份與已繳期數，不與帳單金額重複加總。
- 網站內提醒會在管理員開啟刷卡統計頁時檢查未繳帳單、逾期帳單、額度使用率及即將結束的分期；可標記已處理。
- 可匯出 JSON 備份。資料同步需網路連線及 Supabase 資料表已建立。

### 安全性
刷卡統計入口沿用 Payment Hub 既有管理模式；SQL 資料表使用既有 `public.is_payment_admin()` 管理員判斷函式限制存取。未增加第二套登入介面。請勿公開分享管理員登入憑證。

### 尚未完成的外部設定
此 ZIP 不會自動替你執行 Supabase SQL，也無法代替你部署 GitHub Pages。必須先完成上述 SQL 步驟，否則頁面會顯示雲端資料表尚未建立的錯誤提示。
