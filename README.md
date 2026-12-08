Payment Hub 刷卡統計修正版

銀行已使用額度由該銀行旗下信用卡的未繳帳單餘額自動加總；已繳清帳單不計入，分期餘額不計入。銀行管理只輸入銀行名稱及總額度。銀行編輯函式已加入元素存在檢查，避免移除舊刷卡金額欄位後出現 Cannot set properties of null (setting 'value')。

部署後請在網站按 Ctrl+F5 強制重新載入，避免瀏覽器或 GitHub Pages 快取舊版 script.js。
