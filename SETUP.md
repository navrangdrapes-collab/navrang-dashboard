# Navrang Drapes dashboard: setup guide

This takes about 20 minutes, once. You need your Google account (navrangdrapes@gmail.com), Shopify admin access, and a GitHub account.

**How it fits together**

- **Website** (`web/` folder) is hosted free on GitHub Pages. People log in with an ID (their email) and a password.
- **Backend** (`apps-script/` folder) is a Google Apps Script attached to a Google Sheet. It checks every login and role, then reads and writes the Sheet.
- **Data** is stored as rows in the Google Sheet, one tab per kind of record. RTO photos go into a Google Drive folder next to it. If the website ever breaks, the Sheet still has everything.

---

## Step 1: Create the Google Sheet and backend (10 min)

1. Go to **sheets.google.com** and create a blank sheet. Name it `Navrang Drapes Operations`.
2. In the sheet, open **Extensions → Apps Script**.
3. In the script editor:
   - Delete what's in `Code.gs`, then paste in all of `apps-script/Code.gs`.
   - Click **+ → Script**, name the file `Calc`, and paste in all of `apps-script/Calc.gs`.
   - Open **Project Settings** (gear icon). Tick **Show "appsscript.json" manifest file in editor**. Go back to the editor, open `appsscript.json`, and replace its contents with `apps-script/appsscript.json`.
   - Click **Save**.
4. Choose the `setup` function at the top of the editor and click **Run**. Google asks you to allow access to Sheets, Drive, sending email and connecting to Shopify. Allow it. (Google may warn that the app isn't verified. This is your own script, so click **Advanced → Go to project**.)
5. Go back to the Sheet tab. You'll be asked for your **login email** and a **password**. This creates the first owner login. The tabs (Orders, Calls, RTO, Fin_… and so on) are created automatically.

## Step 2: Connect Shopify (5 min)

Since January 2026, Shopify apps are created in the Dev Dashboard instead of the old "Develop apps" screen.

1. Go to **dev.shopify.com/dashboard** and sign in with your Shopify login.
2. **Create app**, and name it `Navrang Dashboard`.
3. Create a **version** and choose these Admin API access scopes: `read_orders`, `read_products`, `read_inventory`, `read_fulfillments`. Release it.
4. **Install** the app on your store (`nsgkh6-e5.myshopify.com`).
5. On the app's **Settings** page, copy the **Client ID** and **Client secret**.
6. In the Apps Script editor, open **Project Settings → Script properties** and add:
   | Property | Value |
   |---|---|
   | `SHOPIFY_STORE` | `nsgkh6-e5.myshopify.com` |
   | `SHOPIFY_CLIENT_ID` | the Client ID |
   | `SHOPIFY_CLIENT_SECRET` | the Client secret |

   Keep the secret here only. Never paste it into chat or into the website files.
7. Back in the Sheet, use the menu **Navrang Drapes → Sync Shopify now**. The Orders and Products tabs should fill up.

## Step 3: Publish the backend (2 min)

1. In the Apps Script editor, click **Deploy → New deployment**.
2. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**.
   (This lets the website reach the script. The script still refuses everything to anyone without a valid login.)
3. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

After you change the code later, use **Deploy → Manage deployments → Edit → New version** to keep the same URL.

## Step 4: Put the website on GitHub Pages (3 min)

If Claude has already created the repository for you, just do part 2 below.

1. Create a repository (for example `navrang-dashboard`) and upload everything in the `web/` folder.
2. In `config.js`, replace `PASTE_YOUR_APPS_SCRIPT_URL_HERE` with the Web app URL from Step 3, then commit.
3. In the repository, go to **Settings → Pages** and pick Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)**. Save.
4. About a minute later your dashboard is live at `https://<your-github-name>.github.io/navrang-dashboard/`.

GitHub Pages needs a **public** repository on a free GitHub plan. That's fine: the website code holds no passwords, tokens or business data. All data stays in your private Google Sheet and is only sent after login.

## Step 5: Add your team

Log in as owner and open **Team & logins**. Click **+ Add person** and set their name, login email, role and a temporary password. Then:
- **Owner**: Divya and Dad. They see everything, including finance.
- **In-house staff**: orders, dispatch, stock and RTOs, plus purchase entry.
- **Intern**: orders, calls, stock movement, RTOs and the Instagram planner.

Each person can change their password with the **Password** button at the top.

## Step 6: Email reports

Open **Email reports**, add the recipients (Owner, Divya, Dad) and click **Save**. The reports go out from your Gmail automatically:
- **Daily**: every night at 10:30 PM IST
- **Weekly**: Sunday at 11:00 PM IST
- **1st–15th**: the 15th at 11:00 PM IST
- **1st–30th**: the 30th (or the last day of February) at 11:00 PM IST

Google allows about 100 emails a day from a free Gmail account through scripts, which is plenty here.

---

## If something goes wrong

- **"Please log in again"**: logins last 6 hours. Just log in again.
- **Locked out after wrong passwords**: wait 15 minutes, or ask an owner to reset the password.
- **No Shopify data**: check the Script properties, then run **Navrang Drapes → Sync Shopify now** in the Sheet. Any error is shown at the top of the dashboard.
- **The website is down**: your data is safe in the Sheet. You can also open the Sheet directly.
- **Orders before 1 January 2027 are missing**: they are hidden on purpose for the fresh start. They are still in the Orders tab of the Sheet and in Shopify. To change the date, edit `START_AT` in `Code.gs` and deploy a new version.
- **Cancelling an order (staff and owners)**: on Orders & dispatch, press **Cancel order**, pick the reason, then cancel it in the Shopify tab that opens. Staff need their own Shopify login with permission to cancel orders.
- **Dispatching an order (staff and owners)**: press **Dispatch**, open Delhivery One and click **Get AWB number** for the order. The AWB comes back through Shopify, so the Delhivery app must stay connected to the store.
- **Backup**: in Google Sheets, **File → Version history** lets you go back to any earlier state. **File → Download → Excel** gives you an offline copy.
