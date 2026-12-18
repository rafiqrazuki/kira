# ($..$)

The app shows itself as ($..$); in code and file names it is still `kira`.

A personal money tracker for Malaysia: net worth, monthly commitments, budget, debt payoff,
emergency fund, retirement (with EPF), zakat and income tax, all in ringgit.

It is a static page (no build step) that stores each person's figures in Supabase, behind
their own sign-in. Nothing personal lives in this repository.

## Files

- `index.html` – the whole app: page, styles and screen code.
- `kira-core.js` – the sums and data rules. Used by the page and by the test.
- `test.js` – checks the sums with hand-checkable examples: `node test.js`.
- `setup.sql` – the Supabase table and its row rules.
- `capture.sql` – the tables and function for iPhone auto-capture (run after `setup.sql`).
- `icon.svg` – the app icon; the PNGs are rendered from it.

## Storage

One table, `public.kira`: one row per person (`owner` = their user id), the whole document in
`data`, and `rev`, which goes up on every save. A save only lands on the version it started
from, so if two devices change Kira at the same time, the second one reloads instead of
overwriting. Row-level security limits every person to their own row.

Live sync: the table is in the `supabase_realtime` publication, so every open device hears when
its owner's row changes and reloads it. Coming back to the page also reloads, in case the live
connection dropped.

`SUPABASE_URL` and `SUPABASE_KEY` near the top of the script in `index.html` point at the
project. Both are meant to be public; the row rules are what protect the data.

## iPhone auto-capture

A Shortcut on the iPhone sends each Apple Pay payment to Kira. Nothing is installed and it costs
nothing. It covers card payments made with Apple Pay; DuitNow QR, FPX and bank transfers do not
pass through Wallet, so log those with the Quick Log shortcut below or by hand.

How it fits together: the Shortcut calls the database function `kira_capture` with a secret
capture key. The payment waits in the table `kira_inbox`. The next time Kira is opened it files
the payment under Transactions and empties the inbox. A new shop goes under Others; change the category
once in Transactions and the next payment at that shop follows it. The key can add a payment and
nothing else, and making a new key switches the old one off.

Set up once:

1. In the Supabase project, open the SQL editor, paste `capture.sql` and run it.
2. In Kira, open Your data and press Make a capture key. Two values appear, each with a Copy
   button: Address and Capture key.
3. On the iPhone, open Shortcuts > Automation > + > Transaction (named Wallet on iOS 26 and
   later). Tick the cards to watch, choose Run Immediately, switch Notify When Run off, tap Next,
   then New Blank Automation (Create New Shortcut on newer iOS).
4. Add the action Get Contents of URL and set:
   - URL: the Address from Kira
   - Method: POST
   - Request Body: JSON, with four text fields
     - `p_token` = the Capture key
     - `p_amount` = Shortcut Input > Amount
     - `p_merchant` = Shortcut Input > Merchant
     - `p_card` = Shortcut Input > Card
5. In Settings > Apps > Wallet, leave Mobile Data on, or the automation fails away from Wi-Fi.
6. Pay with Apple Pay, then open Kira. A message says the payment was added.

Quick Log, for payments Wallet does not see: make a normal shortcut with two Ask for Input
actions (amount, then shop) and the same Get Contents of URL action, with `p_amount` and
`p_merchant` set to the two answers and `p_card` typed in, for example `DuitNow`. Put it on
Back Tap or the Action Button.

## Testing on your own PC

Serve the folder on `127.0.0.1` and open it with `?test` in the address. The page then runs as
a test copy that keeps figures in the browser only and never touches Supabase:

    python -m http.server 8790 --bind 127.0.0.1
    http://127.0.0.1:8790/?test

## Moving from the PC version

`python wealth.py --export kira.json` in the PC version writes everything to one file. Sign in
here, open Your data, and load that file. Do not commit it: `.gitignore` keeps `.json` files
out of the repository.
