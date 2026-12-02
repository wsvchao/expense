# 報銷記錄 App（網頁版）

放在 GitHub Pages：建議 repo 名稱 `expense`，網址會是 https://wsvchao.github.io/expense/

- 資料（記錄、收據照片、收款資訊）只存在手機瀏覽器裡，不會上傳到 GitHub。
- 換裝置：設定 → 備份全部 → 在新裝置匯入。
- 規則：刷卡用帳單實際 USD；付現用當日市場匯率（currency-api，可手動改）。

## v2
- 出差報銷單可填申請表資料，一鍵產生 Business Trip Approval Form（Word），自動放上你的簽名。
- 「送 Rowland 簽核」用分享選單附檔寄 Email 或傳 Slack；簽好後上傳簽核版，輸出報銷包時會自動附上。
- 簽名圖檔在「設定」上傳，只存在這台裝置。
- Dropbox：分享選單 → Dropbox →「Wen Sheng Chao／報銷」。

## v3
- 記一筆 →「📄 掃描文件」：拍照後自動找收據邊緣（可拖四個角微調），自動拉正、提亮；可選文件（灰階）／黑白／彩色，多頁合成一個 PDF。
- 出差報銷單 →「✒︎ 用 Dropbox Sign 送簽」：先把申請表存到 Dropbox「報銷／待簽」，再開 Dropbox Sign 選檔送給 Rowland（Email 和訊息已自動複製）。

## v4
- 收據可以點開檢視：編輯畫面點縮圖、報銷單列表點「📎 查看」；照片可放大，PDF 逐頁顯示，可左右切換多張，也可「分享」到其他 App。
- 申請表簽核版也可以點「查看」。
- 修正 iPhone 上收據縮圖變成「?」：收據改用更穩定的方式儲存。之前已經壞掉的收據要刪除後重拍。
