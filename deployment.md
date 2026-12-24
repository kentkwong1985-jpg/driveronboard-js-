# 忠迅物流有限公司｜司機入職整合平台 — Linux VPS 部署、更新與備份指引

本文件提供在 **Ubuntu 22.04 / 24.04 LTS** Linux VPS 上部署、反向代理、HTTPS 憑證、日常更新、備份還原與故障排查的完整操作步驟。

---

## 1. 系統架構與重要說明

- **執行環境**：Node.js **v22 LTS**（`server.ts` 使用 Node.js 22 原生 TypeScript 執行，透過 `npm start` 即 `node server.ts` 啟動）。
- **前端建置**：Vite 打包至 `dist/` 目錄，並將 `public/assets/aistudio/` 靜態圖片（公司 Logo 與拼多多教學截圖）一併輸出。
- **執行埠號**：`3002`（程式預設 `3000`，VPS 透過 `.env` 與 PM2 設為 `PORT=3002`；建議僅監聽內網，對外由 Nginx 處理 80/443 HTTPS）。
- **資料儲存與跨裝置同步**：
  > 系統已啟用伺服器端資料儲存（預設位於 `data/store.json` 與 `data/id_photos/`，權限 `600`，採原子性寫入），所有司機手機提交的入職案件、壓縮身份證相片與 App 設定會**即時跨裝置同步**。
  > 更新程式碼或重啟 PM2 時請務必**保留整個 `data/` 目錄**；同時建議搭配定期 VPS 備份與專員後台「匯出 CSV」雙重留存。

---

## 2. 伺服器前置準備

### 2.1 建議規格
- 作業系統：Ubuntu 22.04 LTS 或 24.04 LTS
- CPU / RAM：1 vCPU / 1 GB RAM 以上（建議 2 GB RAM 以便執行 `npm run build`）
- 硬碟空間：20 GB 以上
- 網域：一組已指向 VPS 公網 IP 的域名（本範例為 `onboard.casualworker.top`）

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

> 切勿直接對公網開放 `3002` 埠，應統一經由 Nginx 反向代理對外提供 HTTPS 服務。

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

### 3.2 確認檔案位置與安裝相依套件

解壓縮後，請先確認 `package.json` 直接位於 `/var/www/zhongxun-onboarding/` 內（避免多包一層子資料夾導致 `ENOENT`）：

```bash
cd /var/www/zhongxun-onboarding
ls -la package.json
```

若 `package.json` 多了一層子資料夾，請先移回根目錄：
```bash
mv /var/www/zhongxun-onboarding/子資料夾名稱/{*,.[!.]*} /var/www/zhongxun-onboarding/
rmdir /var/www/zhongxun-onboarding/子資料夾名稱
```

安裝相依套件（**初次無 `package-lock.json` 時請勿使用 `npm ci`**；若遇到 `esbuild@0.25` 與 `vite@8` 的 peer 依賴衝突，先對齊 `esbuild` 版本即可）：

```bash
cd /var/www/zhongxun-onboarding

# 方法 1（推薦）：將 esbuild 對齊至 ^0.28.0 後安裝
sed -i 's/"esbuild": "\^0.25.0"/"esbuild": "^0.28.0"/' package.json
npm install

# 方法 2（快速略過可選依賴檢查）
# npm install --legacy-peer-deps
```

*(待 `package-lock.json` 產生並確認穩定後，後續更新即可改回使用 `npm ci`。)*

### 3.3 設定環境變數（`.env`）

建立 `.env` 檔案並限制僅擁有者可讀取：

```bash
cd /var/www/zhongxun-onboarding
cat <<'EOF' > .env
NODE_ENV=production
PORT=3002
APP_URL=https://onboard.casualworker.top

# 專員後台固定管理密碼（請改為高強度密碼，至少 12 字元）
ADMIN_PASSWORD=請更換為您的高強度密碼

# Session 簽章密鑰（建議用 openssl rand -hex 32 產生，重啟後登入狀態不會失效）
SESSION_SECRET=請更換為隨機64位十六進位字串

# （選填）新司機登記電郵通知 SMTP 設定（收件電郵亦可於專員後台「電郵通知」分頁管理）
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-sender@gmail.com
SMTP_PASS=請填入應用程式專用密碼
SMTP_FROM=忠迅物流司機平台 <your-sender@gmail.com>
NOTIFY_EMAILS=ops@company.com,admin@company.com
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
        PORT: 3002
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

*(執行 `pm2 startup` 後，請複製終端機印出的 `sudo env PATH=...` 指令再貼上執行一次。日後若修改 `ecosystem.config.cjs` 的 `PORT` 等欄位，建議使用 `pm2 delete zhongxun-onboarding && pm2 start ecosystem.config.cjs && pm2 save` 確保新設定生效。)*

驗證服務是否正常運作：
```bash
pm2 status
curl -s http://127.0.0.1:3002/api/health
# 預期回傳：{"ok":true}
```

---

## 4. 設定 Nginx 反向代理與 HTTPS（SSL）

### 4.1 建立 Nginx 站台設定

```bash
sudo nano /etc/nginx/sites-available/zhongxun-onboarding
```

#### 選項 A：使用 Cloudflare Origin Certificate（推薦，目前實際配置）

若您的網域託管於 Cloudflare 並開啟 **Proxy（橘色雲朵）**，建議使用最長 15 年效期的源站憑證搭配 **Full (strict)** 模式：

1. 登入 Cloudflare → 選擇網域 → **SSL/TLS → Origin Server → Create Certificate**（保持預設 RSA 2048 與 15 年效期）。
2. 將產生的公鑰與私鑰存至 `/etc/ssl/cloudflare/`（檔名為 `cert.pem` 與 `key.pem`）：
   ```bash
   sudo mkdir -p /etc/ssl/cloudflare
   sudo nano /etc/ssl/cloudflare/cert.pem   # 貼上 Origin Certificate
   sudo nano /etc/ssl/cloudflare/key.pem    # 貼上 Private Key
   sudo chmod 600 /etc/ssl/cloudflare/key.pem
   sudo chmod 644 /etc/ssl/cloudflare/cert.pem
   ```
3. 貼上以下 Nginx 設定（指向 `127.0.0.1:3002` 與 `cert.pem` / `key.pem`）：
   ```nginx
   server {
       listen 80;
       listen [::]:80;
       server_name onboard.casualworker.top;
       return 301 https://$host$request_uri;
   }

   server {
       listen 443 ssl http2;
       listen [::]:443 ssl http2;
       server_name onboard.casualworker.top;

       ssl_certificate     /etc/ssl/cloudflare/cert.pem;
       ssl_certificate_key /etc/ssl/cloudflare/key.pem;
       ssl_protocols       TLSv1.2 TLSv1.3;

       client_max_body_size 10M;

       add_header X-Content-Type-Options "nosniff" always;
       add_header Referrer-Policy "strict-origin-when-cross-origin" always;

       location / {
           proxy_pass http://127.0.0.1:3002;
           proxy_http_version 1.1;

           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $http_cf_connecting_ip;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto https;

           proxy_connect_timeout 60s;
           proxy_send_timeout 60s;
           proxy_read_timeout 60s;
       }
   }
   ```
4. 建立軟連結（使用 `ln -sf` 確保為 symlink 而非複製檔）、測試並重載 Nginx：
   ```bash
   sudo ln -sf /etc/nginx/sites-available/zhongxun-onboarding /etc/nginx/sites-enabled/zhongxun-onboarding
   sudo nginx -t && sudo systemctl reload nginx
   ```
5. 在 Cloudflare **SSL/TLS → Overview** 選擇 **Full (strict)**，並於 **Edge Certificates** 開啟 **Always Use HTTPS**。

> **重要**：務必確認 `sudo nginx -t` 顯示 `syntax is ok` 與 `test is successful`；若憑證檔名或路徑有誤，`reload` 不會生效，網域可能仍會導向舊站台（例如 `port 3000`）。

#### 選項 B：不使用 Cloudflare 時改用 Let's Encrypt（Certbot）

若未使用 Cloudflare Proxy，可先以 HTTP (`listen 80; proxy_pass http://127.0.0.1:3002;`) 啟用站台，再執行：

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d onboard.casualworker.top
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

# 3. 更新套件（若尚未有 package-lock.json 則改用 npm install）
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

# 4. 重新執行型別檢查與建置
npm run lint
npm run build

# 5. 平滑重啟服務
pm2 restart zhongxun-onboarding --update-env

# 6. 驗證健康檢查
sleep 2
curl -s http://127.0.0.1:3002/api/health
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
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

echo "==> [4/5] 建置前端"
npm run lint
npm run build

echo "==> [5/5] 重啟 PM2 並執行健康檢查"
pm2 restart "$APP_NAME" --update-env
sleep 3
curl -fsS http://127.0.0.1:3002/api/health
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
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi
npm run build

# 4. 重啟服務
pm2 restart zhongxun-onboarding --update-env
```

---

## 6. 備份與還原策略

### 6.1 司機入職資料備份

系統已將所有司機入職案件與 App 下載設定保存在 **`/var/www/zhongxun-onboarding/data/store.json`**，並將壓縮後的司機身份證相片與銀行咭相片（各 1 MB 內）分別私人保存於 **`/var/www/zhongxun-onboarding/data/id_photos/`** 與 **`/var/www/zhongxun-onboarding/data/bank_card_photos/`**（不對外直接公開，僅限專員登入後透過驗證介面檢視）：
1. 下方 `zhongxun-backup.sh` 會自動把整個 `data/` 目錄（包含 `store.json`、`id_photos/` 與 `bank_card_photos/`）一併打包備份，無需額外設定資料庫。
2. 建議專員仍可**定期**登入「專員後台 → 申請案件 → 匯出 CSV / Excel」留存文字報表備查，方便檢視與對帳（注意：CSV／Excel 不包含證件與銀行咭相片，相片需以 `data/` 目錄備份為準）。
3. **更新注意事項**：若透過 ZIP 覆蓋更新程式碼，切勿刪除或覆蓋伺服器原有的 `data/` 目錄（含 `store.json`、`id_photos/` 與 `bank_card_photos/`）。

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

# 收集 Nginx 設定與 Cloudflare 憑證（若有讀取權限）
if [ -r "$NGINX_CONF" ]; then
  cp "$NGINX_CONF" "$TMP_DIR/nginx-zhongxun.conf"
fi
if [ -d /etc/ssl/cloudflare ]; then
  cp -r /etc/ssl/cloudflare "$TMP_DIR/cloudflare-ssl"
fi

# 打包專案程式碼、.env、靜態資源、dist、Nginx 與 Cloudflare SSL 憑證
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

# 4. 還原 Nginx 設定與 Cloudflare 憑證（如需要）
if [ -d /tmp/restore-zx/cloudflare-ssl ]; then
  sudo mkdir -p /etc/ssl/cloudflare
  sudo cp -r /tmp/restore-zx/cloudflare-ssl/* /etc/ssl/cloudflare/
  sudo chmod 600 /etc/ssl/cloudflare/key.pem
  sudo chmod 644 /etc/ssl/cloudflare/cert.pem
fi
if [ -f /tmp/restore-zx/nginx-zhongxun.conf ]; then
  sudo cp /tmp/restore-zx/nginx-zhongxun.conf /etc/nginx/sites-available/zhongxun-onboarding
  sudo ln -sf /etc/nginx/sites-available/zhongxun-onboarding /etc/nginx/sites-enabled/zhongxun-onboarding
  sudo nginx -t && sudo systemctl reload nginx
fi

# 5. 重新安裝套件與啟動服務
cd /var/www/zhongxun-onboarding
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi
pm2 start ecosystem.config.cjs
pm2 save

# 6. 清理暫存與驗證
rm -rf /tmp/restore-zx
curl -s http://127.0.0.1:3002/api/health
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
| 頁面顯示 502 Bad Gateway | Node 服務未啟動或 3002 埠衝突 | 執行 `pm2 status`、`pm2 logs zhongxun-onboarding`、`ss -tulpn \| grep 3002` 排查 |
| 網域仍顯示舊站台（例如 port 3000） | Nginx `sites-enabled/` 為複製檔未更新、憑證檔名錯誤導致 `nginx -t` 未過，或有其他設定檔重複接管 | 確認 `cert.pem`／`key.pem` 路徑正確、使用 `ln -sf` 建立軟連結，執行 `sudo grep -rnE "3000\|3002\|onboard\.casualworker\.top" /etc/nginx/sites-enabled/ /etc/nginx/conf.d/` 後重新 `sudo nginx -t && sudo systemctl reload nginx` |
| 修改 `ecosystem.config.cjs` 的 `PORT` 後無效 | `pm2 restart` 未必重讀設定檔 | 改執行 `pm2 delete zhongxun-onboarding && pm2 start ecosystem.config.cjs && pm2 save` |
| Logo 或教學截圖無法顯示 | 未執行 `npm run build` 或 `dist/assets/aistudio/` 遺失 | 確認 `public/assets/aistudio/` 有圖檔後重新執行 `npm run build` |
| `npm run build` 過程中被中斷（Killed） | VPS 記憶體不足（1 GB RAM 常見） | 建立 2 GB Swap 空間後再重新建置（見下方指令） |
| `npm ci` 報缺少 `package-lock.json` 或 `ENOENT` | 目錄內尚未放入 `package.json`（或解壓縮多了一層資料夾）或尚無 lockfile | 確認 `package.json` 直接位於 `/var/www/zhongxun-onboarding/` 內，初次安裝改用 `npm install` |
| `npm install` 報 `esbuild` 與 `vite@8` 衝突（`ERESOLVE`） | `esbuild`（`^0.25.0`）與 `vite@8` 要求版本（`^0.27 \|\| ^0.28`）差異 | 先將 `package.json` 中 `esbuild` 升至 `^0.28.0` 再執行 `npm install`，或改用 `npm install --legacy-peer-deps` |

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

- [ ] `.env` 與 `/etc/ssl/cloudflare/key.pem` 檔案權限保持 `600`，且未加入 Git 版本控制。
- [ ] `ADMIN_PASSWORD` 與 `SESSION_SECRET` 已設定為高強度隨機字串。
- [ ] UFW 僅開放 `22`（SSH）、`80`（HTTP）、`443`（HTTPS），未直接開放 `3002`。
- [ ] Cloudflare SSL/TLS 模式設為 **Full (strict)** 並開啟 **Always Use HTTPS**。
- [ ] 定期執行 `sudo apt update && sudo apt upgrade -y` 並更新 Node.js 安全補丁。
- [ ] 專員定期自後台匯出 CSV 備份，且 VPS 備份檔（含 `/etc/ssl/cloudflare/`）有定期異地保存。
