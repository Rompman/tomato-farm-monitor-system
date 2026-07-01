蕃茄植栽檢測自走車

--專案簡介--
　　本專案為一套農場監控系統，整合前端網頁、後端伺服器與資料庫，用於顯示環境感測資料與異常紀錄。

--系統功能-
　-即時顯示溫度與濕度資料
　-歷史數據查詢與紀錄
　-異常條件判斷與警報紀錄
　-即時資料更新（WebSocket）
　-攝影機畫面嵌入（ngrok）

--系統架構--
Raspberry Pi（感測資料來源）-> Node.js Server（API / WebSocket）-> MySQL（資料儲存）-> Web 前端（資料顯示）

--使用技術--

　-前端-
　　HTML
　　CSS
　　JavaScript
　　Chart.js
　　Bootstrap

  -後端-
　　Node.js
　　Express.js
　　WebSocket

  -資料庫-
　　MySQL

/*備註
　　本專案為學校專題作品，實體 Raspberry Pi 裝置已歸還，只保留系統程式與設計文件。
　　原先使用之 GCP VM 與 相對應的網域已到期，目前不再提供線上部署環境。
*/