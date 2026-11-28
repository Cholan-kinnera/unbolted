# Operations

## Environments

| Environment | URL | Source |
|---|---|---|
| Production | https://unbolted.vercel.app | `main`, deployed by Vercel on every push |
| Preview | per-branch Vercel URL | any other branch or pull request |
| Local | http://localhost:5173 | `npm run dev` |
| Local production check | http://localhost:4173 | `npm run build && npm run preview` |

Judge load speed and check the security policy on the production build. The
dev server is slower and inlines CSS through JavaScript.

## Release checklist

1. Work on a branch and open a pull request into `main`.
2. `npm run build && npm run preview`. Check both pages and `/credits`, and
   the console for errors or security-policy violations.
3. `npm audit` should report 0 vulnerabilities.
4. If models changed, commit `public/models/` and `public/images/` with the
   code that depends on them.
5. Merge. Vercel deploys production in about a minute.
6. Spot-check https://unbolted.vercel.app, `/showroom` and
   `/showroom?mode=night`.

## Vercel configuration (`vercel.json`)

- **Clean URLs:** `/showroom`, `/credits`.
- **Security headers** on every response (see below).
- **Caching:** `/models` for a day with a week of stale-while-revalidate (the
  file names aren't hashed, so a rebuilt model reaches returning visitors
  within a day). `/images` and `/brand` for a week. JS and CSS under `/assets` have
  content-hashed names, so a new build always gets fresh URLs.

No environment variables are needed.

## Security

The site is static: no server code, database, logins or stored user data.

- **Content Security Policy:** scripts, styles, fonts, images and models
  only from the site itself. No inline scripts or inline styles, no plugins,
  and the page can't be framed.
- **Other headers:** HSTS, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, a strict Referrer-Policy, a Permissions-Policy
  that turns off camera, microphone, location and payment APIs, and
  Cross-Origin-Opener and Cross-Origin-Resource policies.
- `npm run preview` serves the same headers (`vite.config.js`), minus HSTS,
  so violations show up locally.
- No source maps in production. The debug handles `window.__unbolted` and
  `window.__showroom` exist only in development.
- Dependencies are kept current. A transitive `glob` in the model CLI is
  pinned through `overrides` in `package.json`.

The JavaScript a browser downloads is always readable; what protects the
site is access to where it is published from:

- **GitHub:** a branch rule on `main` (require a pull request, block force
  pushes), and two-factor authentication.
- **Vercel:** two-factor authentication, and only trusted members on the
  team.
- Secrets never go in the repo (`.env*` and `*.pem` are git-ignored).

## The reserve form

The form validates its fields and shows a confirmation. Nothing is sent or
stored, and the page says so. To collect real sign-ups, POST the data from
`setupReserveForm()` in `src/animations/story.js` to a form backend, and add
that backend's origin to `connect-src` and `form-action` in the security
policy.

## Changing domain

Update `og:url`, `og:image` and `canonical` in `index.html` and
`showroom.html`, which point at `https://unbolted.vercel.app`.
