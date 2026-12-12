# Hesap yönetimi sekmesi: taslaklar (Aralık 2026)

Owner request: account management (password, name, e-mail, sessions) gets its own admin
panel tab instead of the dossier "Daha fazla" menu, and it must also work on the
owner / admin accounts.

- `draft-a.*` "Arama ve iki sütun": search + filter chips on the left, account card on the right
  (identity, sign-in: temp password, close all sessions, reset 2FA, history).
- `draft-b.*` "Adım adım": one column, find the account -> pick the action -> the form.
  Own account = current password + new password; other admins = temp password after a code.
- `draft-c.*` "Tablo ve yan çekmece": KPI tiles, table of accounts (e-mail masked, sign-in method,
  last sign-in), right drawer with tabs.

Rules in every draft: owner only, own account changes the password with the current password,
other admins get a one-time temp password only after the step-up code and an in-app notice,
admin permissions are never changed from this tab, nobody sees anyone's password.
