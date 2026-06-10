# Green Corridor Backend

Run locally:

1. Create a virtualenv and install dependencies:

   python -m venv .venv
   .\.venv\Scripts\activate
   pip install -r requirements.txt

2. Set environment variables (optional):

   set MONGO_URL=your_mongo_url
   set SECRET_KEY=your_secret_here

3. Run the app:

   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

The API will be available at http://localhost:8000

---

Scripts

- `scripts/create_admin.py` — create/update an admin account from the command line
- `scripts/check_db.py` — quick MongoDB connection check
- `scripts/e2e_test.py` — end-to-end signup → approve → login smoke test
- `scripts/cleanup_test_accounts.py` — remove test driver accounts created by tests

Usage examples:

- List matching test accounts (dry-run):

  python scripts/cleanup_test_accounts.py --dry-run

- Delete matching test accounts (confirm interactively):

  python scripts/cleanup_test_accounts.py

- Delete without confirmation:

  python scripts/cleanup_test_accounts.py --yes

- Specify a custom email regex pattern:

  python scripts/cleanup_test_accounts.py --pattern '^testdriver\+'

Note: Set `MONGO_URL` in your environment or `.env` so the scripts can connect to your database.
