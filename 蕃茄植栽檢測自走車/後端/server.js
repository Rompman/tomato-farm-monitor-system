const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const { createProxyMiddleware } = require('http-proxy-middleware');
const bodyParser = require('body-parser');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json()); // ✅ 解析 JSON 請求（for /upload）
app.use(express.static('public')); // 提供 public 資料夾內的靜態檔案

// ─────────────────────────────────────────────
// MySQL 設定
// ─────────────────────────────────────────────
const connection = mysql.createConnection({
    host: '127.0.0.1',
    user: 'gcp_user',
    password: 'a24493122',
    database: 'farm_monitoring',
    port: 3306
});

connection.connect(err => {
    if (err) {
        console.error('❌ Database connection failed:', err.stack);
        return;
    }
    console.log('✅ Connected to MySQL database.');
});

// ─────────────────────────────────────────────
// 接收樹莓派上傳的 ngrok URL
// ─────────────────────────────────────────────
// 使用 urlencoded 來解析表單資料
app.use(bodyParser.urlencoded({ extended: true }));

let currentNgrokUrl = '';
// 你的 POST 路由
app.post('/update-ngrok-url', (req, res) => {
    const { ngrok_url } = req.body; // 這樣可以解構
    if (!ngrok_url) {
        return res.status(400).send('❌ No ngrok URL provided');
    }
    currentNgrokUrl = ngrok_url;
    console.log(`✅ 收到 ngrok URL: ${ngrok_url}`);
    res.status(200).send('✅ URL updated');
});
// 提供 ngrok URL 給前端
app.get('/get-ngrok-url', (req, res) => {
    if (!currentNgrokUrl) {
        return res.status(404).send('❌ No URL stored yet');
    }
    res.json({ ngrok_url: currentNgrokUrl });
});

// ─────────────────────────────────────────────
// 首頁路由
// ─────────────────────────────────────────────
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', '首頁.html'));
});

// ─────────────────────────────────────────────
// 異狀標示檔案拉取
// ─────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

const imageDir = path.join(__dirname, 'public/image_recognition');

// 取得圖檔清單（包含檔案時間）
app.get('/api/image-files', (req, res) => {
    fs.readdir(imageDir, (err, files) => {
        if (err) return res.status(500).json({ error: '讀取資料夾失敗' });

        const imageFiles = files.filter(f => /\.(jpg|jpeg|png|gif)$/i.test(f));

        const detailedFiles = imageFiles.map(file => {
            const filePath = path.join(imageDir, file);
            const stats = fs.statSync(filePath);
            return {
                name: file,
                mtime: stats.mtime,
            };
        });

        // 依時間由新到舊排序
        detailedFiles.sort((a, b) => b.mtime - a.mtime);

        res.json(detailedFiles);
    });
});

app.delete('/api/image-files/:filename', (req, res) => {
    const filePath = path.join(imageDir, req.params.filename);
    fs.unlink(filePath, err => {
        if (err) return res.status(500).json({ error: '刪除失敗' });
        res.json({ message: '刪除成功' });
    });
});

// ─────────────────────────────────────────────
// 資料上傳 API（樹莓派可 POST 使用）
// ─────────────────────────────────────────────
app.post('/upload', (req, res) => {
    const sensorData = req.body;
    console.log('📩 Received sensor data:', sensorData);

    const sql = 'INSERT INTO sensor_data (temperature, humidity) VALUES (?, ?)';
    connection.query(sql, [sensorData.temperature, sensorData.humidity], (err, results) => {
        if (err) {
            console.error('❌ 新增失敗:', err);
            res.status(500).send('新增失敗');
        } else {
            checkAndInsertAlert(sensorData.temperature, sensorData.humidity);
            res.status(200).send('✅ 資料新增成功');
        }
    });
});

// ─────────────────────────────────────────────
// 查詢所有溫溼度資料（顯示到前端表格用）
// ─────────────────────────────────────────────
app.get('/data', (req, res) => {
    const query = 'SELECT * FROM sensor_data ORDER BY time DESC LIMIT 100';  // 依時間排序，取最近 100 筆資料
    connection.query(query, (err, results) => {
        if (err) {
            console.error('❌ 資料查詢錯誤:', err);
            res.status(500).json({ error: '資料庫查詢失敗' });
        } else {
            res.json(results);  // 把資料傳回前端
        }
    });
});
app.get('/api/all-sensor-data', (req, res) => {
    db.query('SELECT * FROM sensor_data ORDER BY time ASC', (err, results) => {
        if (err) {
            console.error(err);
            res.status(500).json({ error: '資料庫錯誤' });
            return;
        }
        res.json(results);
    });
});

// ─────────────────────────────────────────────
// 刪除資料
// ─────────────────────────────────────────────
app.delete('/delete/:id', (req, res) => {
    const id = req.params.id;
    const sql = 'DELETE FROM sensor_data WHERE id = ?';
    connection.query(sql, [id], (err, results) => {
        if (err) {
            console.error('❌ 刪除資料錯誤:', err);
            res.status(500).send('刪除失敗');
        } else {
            // 刪除資料後，重新查詢最新的資料並檢查異常
            const latestDataQuery = 'SELECT * FROM sensor_data ORDER BY time DESC LIMIT 1';
            connection.query(latestDataQuery, (err, results) => {
                if (err) {
                    console.error('❌ 查詢最新資料錯誤:', err);
                } else if (results.length > 0) {
                    const latestData = results[0];
                    checkAndInsertAlert(latestData.temperature, latestData.humidity);  // 檢查並插入異常
                }
            });

            res.send('✅ 資料刪除成功');
        }
    });
});
app.delete('/delete-alert/:id', (req, res) => {
    const alertId = req.params.id;
    const query = 'DELETE FROM alerts WHERE id = ?';

    connection.query(query, [alertId], (err, result) => {
        if (err) {
            console.error('❌ 刪除異常資料錯誤:', err);
            return res.status(500).send('刪除失敗');
        }

        res.send('✅ 異常資料刪除成功');
    });
});

// ─────────────────────────────────────────────
// 查詢異常紀錄 API
// ─────────────────────────────────────────────
app.get('/api/alerts', (req, res) => {
    const query = 'SELECT * FROM alerts ORDER BY time DESC';  // 依時間排序
    connection.query(query, (err, results) => {
        if (err) {
            console.error('❌ 資料查詢錯誤:', err);
            res.status(500).json({ error: '資料庫查詢失敗' });
        } else {
            res.json(results);  // 把資料傳回前端
        }
    });
});

// ─────────────────────────────────────────────
// 查詢今日異常紀錄
// ─────────────────────────────────────────────
app.get('/api/today-alerts', (req, res) => {
    const sql = `
      SELECT temperature, humidity, time, reason 
      FROM alerts 
      WHERE DATE(time) = CURDATE() 
      ORDER BY time DESC
    `;
    connection.query(sql, (err, results) => {
        if (err) {
            console.error('❌ 查詢今日警報失敗:', err);
            res.status(500).json({ error: '資料庫錯誤' });
        } else {
            res.json(results);
        }
    });
});
// 當日警報數量
app.get('/api/alerts/today-count', (req, res) => {
  const query = `
    SELECT COUNT(*) AS count 
    FROM alerts 
    WHERE DATE(time) = CURDATE()
  `;
  connection.query(query, (err, results) => {
    if (err) {
      return res.status(500).json({ error: '查詢今日異常數量失敗' });
    }
    res.json({ count: results[0].count });
  });
});

// ─────────────────────────────────────────────
// 查詢異常紀錄總數
// ─────────────────────────────────────────────
app.get('/api/alerts/count', (req, res) => {
    const query = 'SELECT COUNT(*) AS count FROM alerts';
    connection.query(query, (err, results) => {
        if (err) {
            return res.status(500).json({ error: '無法查詢警報數量' });
        }
        res.json({ count: results[0].count });
    });
});

// ─────────────────────────────────────────────
// 異常檢查與寫入異常紀錄
// ─────────────────────────────────────────────
function checkAndInsertAlert(temperature, humidity) {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const reasons = [];

    // 溫度警報判斷
    if (temperature >= 38) {
        reasons.push('過熱枯萎的風險');
    } else if (temperature >= 32) {
        reasons.push('溫度過高');
    } else if (temperature <= 5) {
        reasons.push('過冷枯萎的風險');
    } else if (temperature <= 10) {
        reasons.push('溫度過低');
    }

    // 濕度警報判斷
    if (humidity >= 90) {
        reasons.push('高濕嚴重，恐導致病害或根系腐爛');
    } else if (humidity >= 80) {
        reasons.push('濕度過高，需注意病蟲害風險');
    } else if (humidity <= 50) {
        reasons.push('偏乾，影響授粉與開花');
    } else if (humidity <= 40) {
        reasons.push('嚴重乾燥，恐導致脫水與枯萎');
    }

    // 將所有異常條件逐一寫入資料庫
    reasons.forEach(reason => {
        const sql = 'INSERT INTO alerts (temperature, humidity, time, reason) VALUES (?, ?, ?, ?)';
        connection.query(sql, [temperature, humidity, now, reason], (err, results) => {
            if (err) {
                console.error(`❌ 新增異常紀錄失敗（${reason}）:`, err);
            } else {
                console.log(`⚠️ 已新增異常警告至 alerts（${reason}）`);
            }
        });
    });
}

// ─────────────────────────────────────────────
// 建立 HTTP Server 與 WebSocket Server
// ─────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ─────────────────────────────────────────────
// WebSocket 推送資料
// ─────────────────────────────────────────────
wss.on('connection', ws => {
    console.log('🌐 New WebSocket connection');

    // 每 1 秒推送最新一筆
    const latestDataInterval = setInterval(() => {
        const sql = 'SELECT * FROM sensor_data ORDER BY time DESC LIMIT 1';
        connection.query(sql, (err, results) => {
            if (err) {
                console.error('❌ Latest data query error:', err);
                ws.send(JSON.stringify({ error: 'Failed to query latest data' }));
            } else if (results.length > 0) {
                const sensorData = results[0];
                const data = {
                    temperature: sensorData.temperature,
                    humidity: sensorData.humidity,
                    time: sensorData.time
                };

                // 判斷溫濕度並加入警告訊息
                let message = '';
                if (sensorData.temperature > 30) {
                    message = '警告：溫度過高!';
                } else if (sensorData.temperature < 10) {
                    message = '警告：溫度過低!';
                } else if (sensorData.humidity > 80) {
                    message = '警告：濕度過高!';
                } else if (sensorData.humidity < 30) {
                    message = '警告：濕度過低!';
                } else {
                    message = '溫濕度正常';
                }

                // 傳送數據和警告
                ws.send(JSON.stringify({
                    temperature: sensorData.temperature,
                    humidity: sensorData.humidity,
                    time: sensorData.time,
                    message: message
                }));
            } else {
                ws.send(JSON.stringify({ error: 'No latest data found' }));
            }
        });
    }, 1000);

    // 每 2 秒推送最近 100 筆歷史資料
    const historicalDataInterval = setInterval(() => {
        const sql = 'SELECT time, temperature, humidity FROM sensor_data ORDER BY time DESC LIMIT 100';
        connection.query(sql, (err, results) => {
            if (err) {
                console.error('❌ Historical data query error:', err);
                ws.send(JSON.stringify({ error: 'Failed to query historical data' }));
            } else {
                ws.send(JSON.stringify(results));
            }
        });
    }, 2000);

    // 接收來自樹莓派的 obstacle_alert 訊息
    ws.on('message', (message) => {
        console.log('📩 Received message:', message);

        let parsedMessage;
        try {
            parsedMessage = JSON.parse(message);
        } catch (e) {
            console.error('❌ Invalid JSON:', message);
            return;
        }

        if (parsedMessage.type === 'obstacle_alert') {
            console.log('🚧 Obstacle alert received! Broadcasting to clients.');

            // 廣播給所有連接的前端網頁
            wss.clients.forEach(function each(client) {
                if (client.readyState === WebSocket.OPEN) {
                    client.send(JSON.stringify({
                        type: 'alert',
                        message: parsedMessage.message
                    }));
                }
            });
        }
        
        // 處理 ping 訊息，回應 pong 訊息
        if (parsedMessage.type === 'ping') {
            console.log('🟢 Received ping, sending pong');
            ws.send(JSON.stringify({ type: 'pong' }));
        }
    });

    ws.on('close', () => {
        console.log('🔌 WebSocket disconnected');
        clearInterval(latestDataInterval);
        clearInterval(historicalDataInterval);
    });
});

// ─────────────────────────────────────────────
// 啟動 server
// ─────────────────────────────────────────────
server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running at http://tomale5vpojesc.com`);
});
