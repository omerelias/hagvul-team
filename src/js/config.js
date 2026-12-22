// The publishable key is public by design: on its own it opens nothing. Every call also needs the phone's
// personal token, and the server functions decide what that person may do (see sql/schema.sql).
const test = typeof HG_TEST_API !== 'undefined' ? HG_TEST_API : ''; // set only by the automated tests' build
export default {
  API: test || 'https://gnxbkoriqueethkkrtho.supabase.co',
  KEY: test ? 'test' : 'sb_publishable_lC1BT8XK-F2eShMjctgFEA_VWD3_Pe4',
  REALTIME: !test,
  POLL_MS: test ? 1500 : 15000,
  // On localhost the app runs as a demo (data stays in this browser) unless the address has ?live
  DEMO: !test && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !/[?&]live\b/.test(location.search),
  BUCKET: 'hagvul-files',
  BAKERY: 'מאפיית הגבול',
  MENU_URL: 'https://maafiat-hagvul-menu.vercel.app',
};
