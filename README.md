# cutebook

Guestbook service\
Features images, private messages and RSS feed generation

## Setup

Requires Node 18+, Wrangler CLI, and a Backblaze B2 account.

```bash
npm install
```

Create a `.env` file with your B2 credentials:

```env
S3_KEY_ID=somethingsomething_1
S3_APPLICATION_KEY=somethingsomething_2
S3_REGION=somethingsomething_3
S3_ENDPOINT=somethingsomething_4
```

Run locally:

```bash
npm run dev
```

Deploy:

```bash
npm run deploy
```

## Endpoints

- `GET /` - landing page

- `GET /register` - guestbook registration page
- `GET /login` - guestbook login page

- `GET /b/{handle}` - public guestbook page
- `GET /me` - redirect to the logged-in guestbook
- `GET /manage` - guestbook settings page
- `GET /rss/{handle}-{hash}.xml` - fetch a private RSS feed

- `GET /api/guestbook` - list guestbooks
- `GET /api/guestbook/{handle}` - fetch a guestbook
- `POST /api/guestbook/{handle}` - register a guestbook
- `PUT /api/guestbook/{handle}` - update guestbook settings
- `DELETE /api/guestbook/{handle}` - delete a guestbook

- `GET /api/messages/{handle}` - list messages
- `POST /api/messages/{handle}` - submit a message
- `DELETE /api/messages/{handle}?id={id}` - delete a message

- `POST /api/sessions` - log in and create a session
- `DELETE /api/sessions` - log out and delete a session

- `GET /user_image/{filename}` - fetch an uploaded image

## Layout

- `src/index.js` - request routing and page rendering
- `src/utils.js` - database setup and shared helpers
- `src/user_image.js` - uploaded image serving
- `src/rss.js` - RSS feed generation
- `src/api/guestbook.js` - guestbook API
- `src/api/messages.js` - message API and image uploads
- `src/api/sessions.js` - login and logout sessions

- `pages/` - full HTML page templates
- `components/` - reusable message and settings components

- `public/css/` - stylesheets
- `public/js/` - browser scripts and theme defaults
- `public/img/` - static images

## License

MIT, see [LICENSE.txt](LICENSE.txt)
