# 忠迅物流有限公司｜司機入職整合平台 — Linux VPS 部署、更新與備份指引

本文件提供在 **Ubuntu 22.04 / 24.04 LTS** Linux VPS 上部署、反向代理、HTTPS 憑證、日常更新、備份還原與故障排查的完整操作步驟。

---

## 1. 系統架構與重要說明

- **執行環境**：Node.js **v22 LTS**（`server.ts` 使用 Node.js 22 原生 TypeScript 執行，透過 `npm start` 即 `node server.ts` 啟動）。
- **前端建置**：Vite 打包至 `dist/` 目錄，並將 `public/assets/aistudio/` 靜態圖片（公司 Logo 與拼多多教學截圖）一併輸出。
- **預設埠號**：`3000`（建議僅監聽內網，對外由 Nginx 處理 80/443 HTTPS）。
- **重要資料備份提醒**：
  > 目前系統採用**瀏覽器本機暫存（`localStorage`）示範模式**，司機提交的入職案件與第 3 個 App 設定儲存在使用者的瀏覽器中，尚未寫入伺服器資料庫。
  > 因此定期備份包含兩部分：
  > 1. **業務案件資料**：由專員定期於「專員後台 → 匯出 CSV」下載留存。
  > 2. **伺服器設定與程式碼**：定期備份 VPS 上的 `.env`、Nginx 設定與應用程式版本。

---

## 2. 伺服器前置準備

### 2.1 建議規格
- 作業系統：Ubuntu 22.04 LTS 或 24.04 LTS
- CPU / RAM：1 vCPU / 1 GB RAM 以上（建議 2 GB RAM 以便執行 `npm run build`）
- 硬碟空間：20 GB 以上
- 網域：一組已指向 VPS 公網 IP 的域名（例如 `onboard.example.com`）

### 2.2 更新系統與安裝基礎工具

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git nginx ufw tar unzip
```

### 2.3 安裝 Node.js 22 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # 請確認顯示 v22.x.x
npm -v
```

### 2.4 安裝 PM2（行程管理與開機自動重啟）

```bash
sudo npm install -g pm2
```

### 2.5 設定防火牆（UFW）

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

> 切勿直接對公網開放 `3000` 埠，應統一經由 Nginx 反向代理對外提供 HTTPS 服務。

---

## 3. 首次部署步驟

### 3.1 建立部署目錄並取得程式碼

假設將專案部署在 `/var/www/zhongxun-onboarding`：

```bash
sudo mkdir -p /var/www/zhongxun-onboarding
sudo chown -R $USER:$USER /var/www/zhongxun-onboarding
cd /var/www/zhongxun-onboarding
```

**方式 A：使用 Git Clone**
```bash
git clone <您的倉庫網址> .
```

**方式 B：從本機上傳壓縮檔（SCP）**
在本機電腦執行：
```bash
scp project.zip user@YOUR_VPS_IP:/var/www/zhongxun-onboarding/
```
回到 VPS 解壓縮（請確認壓縮檔不含 `node_modules` 與舊 `.env`）：
```bash
cd /var/www/zhongxun-onboarding
unzip project.zip
rm project.zip
```

### 3.2 安裝相依套件

```bash
cd /var/www/zhongxun-onboarding
npm ci
```

*(若專案目錄沒有 `package-lock.json`，請改執行 `npm install`。)*

### 3.3 設定環境變數（`.env`）

建立 `.env` 檔案並限制僅擁有者可讀取：

```bash
cd /var/www/zhongxun-onboarding
cat <<'EOF' > .env
NODE_ENV=production
PORT=3000
APP_URL=https://onboard.example.com

# 專員後台固定管理密碼（請改為高強度密碼，至少 12 字元）
ADMIN_PASSWORD=請更換為您的高強度密碼

# Session 簽章密鑰（建議用 openssl rand -hex 32 產生，重啟後登入狀態不會失效）
SESSION_SECRET=請更換為隨機64位十六進位字串
EOF

chmod 600 .env
```

產生隨機 `SESSION_SECRET` 的指令：
```bash
openssl rand -hex 32
```

> **安全提醒**：切勿將 `.env` 提交至 Git 倉庫；若未來有使用其他 API 金鑰，也一律僅放在伺服器端 `.env` 中。

### 3.4 建置前端靜態檔

```bash
cd /var/www/zhongxun-onboarding
npm run build
```

確認建置輸出存在：
```bash
ls -la dist/
ls -la dist/assets/aistudio/
```

### 3.5 使用 PM2 啟動並設定開機自動啟動

在專案根目錄建立 `ecosystem.config.cjs`：

```bash
cat <<'EOF' > /var/www/zhongxun-onboarding/ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'zhongxun-onboarding',
      cwd: '/var/www/zhongxun-onboarding',
      script: 'node',
      args: 'server.ts',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
EOF
```

啟動服務並儲存開機設定：

```bash
cd /var/www/zhongxun-onboarding
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

*(執行 `pm2 startup` 後，請複製終端機印出的 `sudo env PATH=...` 指令再貼上執行一次。)*

驗證服務是否正常運作：
```bash
pm2 status
curl -s http://127.0.0.1:3000/api/health
# 預期回傳：{"ok":true}
```

---

## 4. 設定 Nginx 反向代理與 HTTPS（SSL）

### 4.1 建立 Nginx 站台設定

```bash
sudo nano /etc/nginx/sites-available/zhongxun-onboarding
```

貼上以下內容（將 `onboard.example.com` 換成您的實際網域）：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name onboard.example.com;

    client_max_body_size 10M;

    # 基本安全標頭
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }
}
```

啟用設定並重新載入 Nginx：

```bash
sudo ln -s /etc/nginx/sites-available/zhongxun-onboarding /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 4.2 申請免費 SSL 憑證（Let's Encrypt / Certbot）

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d onboard.example.com
```

測試自動續期排程：
```bash
sudo certbot renew --dry-run
```

> **提醒**：如果系統內「第 3 個 App 下載網址」是 `http://`，部分瀏覽器仍能直接開啟外部新分頁下載；若要避免混用協定疑慮，建議確認該下載站點是否同時支援 `https://`。

---

## 5. 日常更新與回滾流程

### 5.1 手動更新步驟（Git 部署）

```bash
cd /var/www/zhongxun-onboarding

# 1. 先備份目前設定與版本資訊
cp .env /var/backups/zhongxun-env-$(date +%Y%m%d-%H%M).bak
git rev-parse HEAD > /var/backups/zhongxun-last-commit.txt

# 2. 拉取最新程式碼
git pull origin main

# 3. 更新套件（若 package.json 有變更）
npm ci

# 4. 重新執行型別檢查與建置
npm run lint
npm run build

# 5. 平滑重啟服務
pm2 restart zhongxun-onboarding --update-env

# 6. 驗證健康檢查
sleep 2
curl -s http://127.0.0.1:3000/api/health
```

### 5.2 建立一鍵更新腳本 `update.sh`

```bash
cat <<'EOF' > /var/www/zhongxun-onboarding/update.sh
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/var/www/zhongxun-onboarding"
BACKUP_DIR="/var/backups/zhongxun"
APP_NAME="zhongxun-onboarding"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"
cd "$APP_DIR"

echo "==> [1/5] 備份目前 .env 與 dist/"
cp .env "$BACKUP_DIR/env-$TIMESTAMP.bak"
if [ -d dist ]; then
  tar -czf "$BACKUP_DIR/dist-$TIMESTAMP.tar.gz" dist
fi
if [ -d .git ]; then
  git rev-parse HEAD > "$BACKUP_DIR/commit-$TIMESTAMP.txt"
fi

echo "==> [2/5] 拉取最新程式碼"
git pull origin main

echo "==> [3/5] 安裝相依套件"
npm ci

echo "==> [4/5] 建置前端"
npm run lint
npm run build

echo "==> [5/5] 重啟 PM2 並執行健康檢查"
pm2 restart "$APP_NAME" --update-env
sleep 3
curl -fsS http://127.0.0.1:3000/api/health
echo ""
echo "==> 更新完成！"
EOF

chmod +x /var/www/zhongxun-onboarding/update.sh
```

日後只需執行：
```bash
/var/www/zhongxun-onboarding/update.sh
```

### 5.3 若更新失敗如何回滾（Rollback）

```bash
cd /var/www/zhongxun-onboarding

# 1. 查看先前紀錄的 commit
cat /var/backups/zhongxun/commit-*.txt | tail -n 1

# 2. 退回前一個穩定版本
git checkout <上一個commit雜湊>

# 3. 還原套件與重建
npm ci
npm run build

# 4. 重啟服務
pm2 restart zhongxun-onboarding --update-env
```

---

## 6. 備份與還原策略

### 6.1 司機入職資料備份（重要）

由於目前案件資料與第 3 個 App 設定儲存在使用者的瀏覽器 `localStorage`：
1. 請專員**每日下班前**登入「專員後台 → 申請案件 → 匯出 CSV」。
2. 將 CSV 檔案存至公司雲端硬碟（如 Google Drive / OneDrive）或內部檔案伺服器。
3. 若計畫多人多裝置即時共用資料，建議後續升級接入伺服器端資料庫（例如 PostgreSQL 或 Firebase Firestore），屆時即可納入自動化資料庫定時備份。

### 6.2 伺服器自動化每日備份腳本（`backup.sh`）

備份範圍：專案檔案（排除 `node_modules`）、`.env`、Nginx 站台設定、PM2 設定，並自動清理 14 天前的舊備份。

```bash
sudo mkdir -p /var/backups/zhongxun
sudo chown -R $USER:$USER /var/backups/zhongxun

cat <<'EOF' > /usr/local/bin/zhongxun-backup.sh
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/var/www/zhongxun-onboarding"
BACKUP_DIR="/var/backups/zhongxun"
NGINX_CONF="/etc/nginx/sites-available/zhongxun-onboarding"
DATE_STR="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/zhongxun-full-$DATE_STR.tar.gz"
RETENTION_DAYS=14

mkdir -p "$BACKUP_DIR"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 收集 Nginx 設定（若有讀取權限）
if [ -r "$NGINX_CONF" ]; then
  cp "$NGINX_CONF" "$TMP_DIR/nginx-zhongxun.conf"
fi

# 打包專案程式碼、.env、靜態資源與 dist
tar -czf "$ARCHIVE" \
  --exclude='node_modules' \
  --exclude='.git' \
  -C /var/www zhongxun-onboarding \
  -C "$TMP_DIR" .

chmod 600 "$ARCHIVE"

# 刪除超過保留天數的舊備份
find "$BACKUP_DIR" -name "zhongxun-full-*.tar.gz" -type f -mtime +"$RETENTION_DAYS" -delete

echo "[$(date)] Backup completed: $ARCHIVE"
EOF

sudo chmod +x /usr/local/bin/zhongxun-backup.sh
```

手動測試執行一次：
```bash
sudo /usr/local/bin/zhongxun-backup.sh
ls -lh /var/backups/zhongxun/
```

### 6.3 設定每日定時備份（Cron）

```bash
sudo crontab -e
```

在檔案末尾加入（每天凌晨 03:30 自動備份，並寫入記錄檔）：

```cron
30 3 * * * /usr/local/bin/zhongxun-backup.sh >> /var/log/zhongxun-backup.log 2>&1
```

### 6.4 建議異地備份（Off-site）

定期將 `/var/backups/zhongxun/` 同步至另一台主機或物件儲存（S3 / R2 / Google Cloud Storage）：

```bash
# 範例：下載最新備份到本機
scp user@YOUR_VPS_IP:/var/backups/zhongxun/zhongxun-full-*.tar.gz ./backups/
```

### 6.5 還原流程（Disaster Recovery）

當需要於新 VPS 或舊主機還原時：

```bash
# 1. 停止目前服務（若存在）
pm2 stop zhongxun-onboarding || true

# 2. 解壓指定備份檔
mkdir -p /tmp/restore-zx
tar -xzf /var/backups/zhongxun/zhongxun-full-YYYYMMDD-HHMMSS.tar.gz -C /tmp/restore-zx

# 3. 還原程式與 .env
rm -rf /var/www/zhongxun-onboarding
mv /tmp/restore-zx/zhongxun-onboarding /var/www/zhongxun-onboarding
chmod 600 /var/www/zhongxun-onboarding/.env

# 4. 還原 Nginx 設定（如需要）
if [ -f /tmp/restore-zx/nginx-zhongxun.conf ]; then
  sudo cp /tmp/restore-zx/nginx-zhongxun.conf /etc/nginx/sites-available/zhongxun-onboarding
  sudo nginx -t && sudo systemctl reload nginx
fi

# 5. 重新安裝套件與啟動服務
cd /var/www/zhongxun-onboarding
npm ci
pm2 start ecosystem.config.cjs
pm2 save

# 6. 清理暫存與驗證
rm -rf /tmp/restore-zx
curl -s http://127.0.0.1:3000/api/health
```

---

## 7. 常用維運與故障排查指令

### 7.1 檢視服務與日誌

```bash
pm2 status
pm2 logs zhongxun-onboarding --lines 100
sudo tail -n 50 /var/log/nginx/error.log
sudo tail -n 50 /var/log/nginx/access.log
```

### 7.2 常見問題對照

| 問題現象 | 可能原因 | 處理方式 |
| --- | --- | --- |
| 啟動報 `SyntaxError` 或 `express` 匯入錯誤 | Node.js 版本過舊（低於 v22） | 執行 `node -v` 確認為 v22.x，必要時重新安裝 NodeSource 22.x |
| 專員後台顯示「首次設定密碼」 | `.env` 未設定 `ADMIN_PASSWORD` 或 PM2 未帶入環境變數 | 確認 `.env` 已填入 `ADMIN_PASSWORD` 且使用 `pm2 restart zhongxun-onboarding --update-env` 重啟 |
| 每次重啟後專員需重新登入 | 未設定固定 `SESSION_SECRET` | 在 `.env` 加入 `SESSION_SECRET=$(openssl rand -hex 32)` 並重啟 |
| 頁面顯示 502 Bad Gateway | Node 服務未啟動或 3000 埠衝突 | 執行 `pm2 status`、`pm2 logs zhongxun-onboarding`、`ss -tulpn \| grep 3000` 排查 |
| Logo 或教學截圖無法顯示 | 未執行 `npm run build` 或 `dist/assets/aistudio/` 遺失 | 確認 `public/assets/aistudio/` 有圖檔後重新執行 `npm run build` |
| `npm run build` 過程中被中斷（Killed） | VPS 記憶體不足（1 GB RAM 常見） | 建立 2 GB Swap 空間後再重新建置（見下方指令） |

### 7.3 小記憶體 VPS 建立 2 GB Swap

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

---

## 8. 安全性定期檢查清單

- [ ] `.env` 檔案權限保持 `600`，且未加入 Git 版本控制。
- [ ] `ADMIN_PASSWORD` 與 `SESSION_SECRET` 已設定為高強度隨機字串。
- [ ] UFW 僅開放 `22`（SSH）、`80`（HTTP）、`443`（HTTPS），未直接開放 `3000`。
- [ ] 定期執行 `sudo apt update && sudo apt upgrade -y` 並更新 Node.js 安全補丁。
- [ ] `certbot renew --dry-run` 正常通過。
- [ ] 專員定期自後台匯出 CSV 備份，且 VPS 備份檔有定期異地保存。
