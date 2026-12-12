/* ========== SUPABASE CLIENT ========== */
const SUPABASE_URL = 'https://yuyfurkzeomniwynfjyj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_tLP59OmTBrU7nK-_aF4QXQ_HuPA3laN';
// The account library comes from a CDN: if it is blocked (ad blocker, network), the rest of
// the page keeps working — account functions just report that the service is unavailable.
// « Mot de passe oublié » : le lien du mail revient ici avec type=recovery dans l'adresse.
// Lu tout de suite, avant que Supabase ne nettoie l'adresse.
// Lien du mail ROLF : maisonrolf.com/fidelite.html?type=recovery&token_hash=… — le lien n'est
// « consommé » qu'au clic sur « Enregistrer » (les robots qui testent les liens ne l'abîment pas).
const ROLF_RECOVERY_TOKEN = (() => {
  const q = new URLSearchParams(location.search);
  const t = q.get('token_hash') || '';
  return q.get('type') === 'recovery' && /^[A-Za-z0-9_-]{10,200}$/.test(t) ? t : '';
})();
const ROLF_RECOVERY = !!ROLF_RECOVERY_TOKEN || /(^|[#&?])type=recovery(&|$)/.test(location.hash + '&' + location.search);
const sbClient = typeof supabase !== 'undefined' ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const ROLF_NO_ACCOUNT = { fr: 'Service de compte momentanément indisponible. Réessayez plus tard.', en: 'Account service temporarily unavailable. Please try again later.',
  de: 'Kontodienst vorübergehend nicht verfügbar. Bitte später erneut versuchen.', es: 'Servicio de cuenta no disponible por el momento. Inténtalo más tarde.',
  it: 'Servizio account momentaneamente non disponibile. Riprova più tardi.', nl: 'Accountservice tijdelijk niet beschikbaar. Probeer het later opnieuw.' };
function rolfNeedClient() {
  if (!sbClient) throw new Error(ROLF_NO_ACCOUNT[document.documentElement.lang] || ROLF_NO_ACCOUNT.en);
}

/* ========== AUTH ========== */
const ROLF_LANG = document.documentElement.lang === 'fr' || !document.documentElement.lang ? 'fr' : 'en'; // other languages: English messages

// Messages of the account forms checked before sending (and the server's technical answers), 6 languages
const ROLF_FORM_MSG = {
  fr: { fill: 'Indiquez votre email et votre mot de passe.', email: "Cette adresse email n'est pas valide (exemple : marie@exemple.com).", name: 'Indiquez votre prénom.', generic: 'Une erreur est survenue. Réessayez dans un instant.', reviewLimit: "Vous avez déjà publié plusieurs avis aujourd'hui, merci ! Réessayez demain.", reviewLong: 'Votre avis est trop long (2 000 caractères maximum).' },
  en: { fill: 'Enter your email and password.', email: 'This email address is not valid (example: marie@example.com).', name: 'Enter your first name.', generic: 'Something went wrong. Please try again in a moment.', reviewLimit: 'You have already posted several reviews today, thank you! Please try again tomorrow.', reviewLong: 'Your review is too long (2,000 characters maximum).' },
  de: { fill: 'Bitte geben Sie Ihre E-Mail-Adresse und Ihr Passwort ein.', email: 'Diese E-Mail-Adresse ist ungültig (Beispiel: marie@beispiel.de).', name: 'Bitte geben Sie Ihren Vornamen ein.', generic: 'Ein Fehler ist aufgetreten. Bitte versuchen Sie es gleich noch einmal.', reviewLimit: 'Sie haben heute bereits mehrere Bewertungen veröffentlicht, danke! Bitte versuchen Sie es morgen wieder.', reviewLong: 'Ihre Bewertung ist zu lang (maximal 2.000 Zeichen).' },
  es: { fill: 'Indica tu correo y tu contraseña.', email: 'Esta dirección de correo no es válida (ejemplo: marie@ejemplo.com).', name: 'Indica tu nombre.', generic: 'Se ha producido un error. Inténtalo de nuevo en un momento.', reviewLimit: 'Ya has publicado varias opiniones hoy, ¡gracias! Inténtalo de nuevo mañana.', reviewLong: 'Tu opinión es demasiado larga (2000 caracteres como máximo).' },
  it: { fill: 'Inserisci email e password.', email: 'Questo indirizzo email non è valido (esempio: marie@esempio.it).', name: 'Inserisci il tuo nome.', generic: 'Si è verificato un errore. Riprova tra un momento.', reviewLimit: 'Hai già pubblicato diverse recensioni oggi, grazie! Riprova domani.', reviewLong: 'La tua recensione è troppo lunga (massimo 2000 caratteri).' },
  nl: { fill: 'Vul je e-mailadres en wachtwoord in.', email: 'Dit e-mailadres is ongeldig (voorbeeld: marie@voorbeeld.nl).', name: 'Vul je voornaam in.', generic: 'Er ging iets mis. Probeer het zo opnieuw.', reviewLimit: 'Je hebt vandaag al meerdere reviews geplaatst, bedankt! Probeer het morgen opnieuw.', reviewLong: 'Je review is te lang (maximaal 2000 tekens).' },
};
function rolfFormMsg(key) { return (ROLF_FORM_MSG[document.documentElement.lang] || ROLF_FORM_MSG.en)[key]; }
const ROLF_EMAIL_RX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;   // same rule as the database

function rolfAuthError(message) {
  const known = document.documentElement.lang === 'nl' ? {
    'User already registered': 'Er bestaat al een account met dit e-mailadres.',
    'Invalid login credentials': 'Onjuist e-mailadres of wachtwoord.',
    'Password should be at least 6 characters': 'Het wachtwoord moet minstens 6 tekens hebben.',
    'Email not confirmed': 'Bevestig eerst je e-mailadres (kijk in je inbox).',
    'Token has expired or is invalid': 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan via « Wachtwoord vergeten? ».',
    'Email link is invalid or has expired': 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan via « Wachtwoord vergeten? ».',
  } : document.documentElement.lang === 'it' ? {
    'User already registered': 'Esiste già un account con questa email.',
    'Invalid login credentials': 'Email o password errate.',
    'Password should be at least 6 characters': 'La password deve contenere almeno 6 caratteri.',
    'Email not confirmed': 'Conferma la tua email prima di accedere (controlla la posta in arrivo).',
    'Token has expired or is invalid': 'Questo link è scaduto o è già stato usato. Richiedine uno nuovo con « Password dimenticata? ».',
    'Email link is invalid or has expired': 'Questo link è scaduto o è già stato usato. Richiedine uno nuovo con « Password dimenticata? ».',
  } : document.documentElement.lang === 'es' ? {
    'User already registered': 'Ya existe una cuenta con este correo.',
    'Invalid login credentials': 'Correo o contraseña incorrectos.',
    'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres.',
    'Email not confirmed': 'Confirma tu correo antes de iniciar sesión (revisa tu bandeja de entrada).',
    'Token has expired or is invalid': 'Este enlace ha caducado o ya se ha usado. Pide uno nuevo con « ¿Olvidaste tu contraseña? ».',
    'Email link is invalid or has expired': 'Este enlace ha caducado o ya se ha usado. Pide uno nuevo con « ¿Olvidaste tu contraseña? ».',
  } : document.documentElement.lang === 'de' ? {
    'User already registered': 'Mit dieser E-Mail-Adresse besteht bereits ein Konto.',
    'Invalid login credentials': 'E-Mail oder Passwort ist falsch.',
    'Password should be at least 6 characters': 'Das Passwort muss mindestens 6 Zeichen haben.',
    'Email not confirmed': 'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse (siehe Posteingang).',
    'Token has expired or is invalid': 'Dieser Link ist abgelaufen oder wurde schon benutzt. Fordern Sie über « Passwort vergessen? » einen neuen an.',
    'Email link is invalid or has expired': 'Dieser Link ist abgelaufen oder wurde schon benutzt. Fordern Sie über « Passwort vergessen? » einen neuen an.',
  } : ROLF_LANG === 'en' ? {
    'User already registered': 'An account already exists with this email.',
    'Invalid login credentials': 'Incorrect email or password.',
    'Password should be at least 6 characters': 'Password must be at least 6 characters.',
    'Email not confirmed': 'Confirm your email before signing in (check your inbox).',
    'Token has expired or is invalid': 'This link has expired or was already used. Request a new one with « Forgot password? ».',
    'Email link is invalid or has expired': 'This link has expired or was already used. Request a new one with « Forgot password? ».',
  } : {
    'User already registered': 'Un compte existe déjà avec cet email.',
    'Invalid login credentials': 'Email ou mot de passe incorrect.',
    'Password should be at least 6 characters': 'Le mot de passe doit faire au moins 6 caractères.',
    'Email not confirmed': 'Confirmez votre email avant de vous connecter (vérifiez votre boîte de réception).',
    'Token has expired or is invalid': 'Ce lien a expiré ou a déjà servi. Redemandez-en un avec « Mot de passe oublié ? ».',
    'Email link is invalid or has expired': 'Ce lien a expiré ou a déjà servi. Redemandez-en un avec « Mot de passe oublié ? ».',
  };
  const m = String(message || '').trim().replace(/\.$/, '');
  if (known[m]) return known[m];
  if (/^(Anonymous sign-ins are disabled|missing email or phone|Signup requires a valid password)/i.test(m)) return rolfFormMsg('fill');
  if (/validate email|invalid format|email address .* is invalid/i.test(m)) return rolfFormMsg('email');
  console.error('auth:', message);
  return rolfFormMsg('generic');   // never show a technical English message to the customer
}
// Checked in the browser before anything is sent
function rolfCheckAuthFields(email, password, name) {
  if (name !== undefined && !String(name).trim()) throw new Error(rolfFormMsg('name'));
  if (!email || !password) throw new Error(rolfFormMsg('fill'));
  if (!ROLF_EMAIL_RX.test(email) || email.length > 200) throw new Error(rolfFormMsg('email'));
}

async function rolfSignUp(email, password, displayName) {
  rolfCheckAuthFields(email, password, displayName);
  if (password.length < 6) throw new Error(rolfAuthError('Password should be at least 6 characters'));
  rolfNeedClient();
  const { data, error } = await sbClient.auth.signUp({
    email, password,
    options: { data: { display_name: displayName } },
  });
  if (error) throw new Error(rolfAuthError(error.message));
  return data;
}

async function rolfSignIn(email, password) {
  rolfCheckAuthFields(email, password);
  rolfNeedClient();
  const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
  if (error) throw new Error(rolfAuthError(error.message));
  return data;
}

async function rolfSignOut() {
  if (!sbClient) return;
  await sbClient.auth.signOut();
}

async function rolfGetSession() {
  if (!sbClient) return null;
  const { data } = await sbClient.auth.getSession();
  return data.session;
}

/* ========== FORGOTTEN PASSWORD ========== */
async function rolfResetPassword(email) {
  rolfNeedClient();
  const { error } = await sbClient.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) throw new Error(rolfAuthError(error.message));
}
function rolfOnPasswordRecovery(cb) {
  let done = false;
  const once = () => { if (!done) { done = true; cb(); } };
  if (ROLF_RECOVERY) once();
  if (sbClient) sbClient.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') once(); });
}
let rolfRecoveryVerified = false;
async function rolfUpdatePassword(password) {
  rolfNeedClient();
  if (!password || password.length < 6) throw new Error(rolfAuthError('Password should be at least 6 characters'));
  if (ROLF_RECOVERY_TOKEN && !rolfRecoveryVerified) {
    const v = await sbClient.auth.verifyOtp({ token_hash: ROLF_RECOVERY_TOKEN, type: 'recovery' });
    if (v.error) throw new Error(rolfAuthError(v.error.message));
    rolfRecoveryVerified = true;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  }
  const { error } = await sbClient.auth.updateUser({ password });
  if (error) throw new Error(rolfAuthError(error.message));
}

/* ========== LOYALTY ========== */
async function rolfGetLoyaltyBalance(userId) {
  if (!sbClient) return 0;
  const { data, error } = await sbClient
    .from('loyalty_balances')
    .select('balance')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) { console.error('loyalty balance:', error); return 0; }
  return data?.balance ?? 0;
}

/* ========== ORDERS ========== */
// Links to the customer's own invoices (PDF), by order number. Empty map if none or unreadable.
async function rolfGetMyInvoices() {
  const out = new Map();
  if (!sbClient) return out;
  const { data, error } = await sbClient.rpc('mes_factures');
  if (error) { console.error('invoices:', error); return out; }
  for (const r of data || []) {
    if (/^F-\d{4}-\d{4,6}$/.test(r.numero) && /^[0-9a-f-]{36}$/.test(r.jeton) && !out.has(r.commande))
      out.set(r.commande, SUPABASE_URL + '/functions/v1/facture?n=' + encodeURIComponent(r.numero) + '&t=' + encodeURIComponent(r.jeton));
  }
  return out;
}

// The customer's paid orders, read from their own loyalty history (RLS: only their rows).
// One line per order number: date, points earned, refunded or not. null = could not be read.
async function rolfGetMyOrders() {
  if (!sbClient) return null;
  const { data, error } = await sbClient
    .from('loyalty_transactions')
    .select('order_id, points, reason, created_at')
    .in('reason', ['achat', 'remboursement achat'])
    .not('order_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) { console.error('orders:', error); return null; }
  const byOrder = new Map();
  for (const r of data || []) {
    const o = byOrder.get(r.order_id) || { order: r.order_id, date: r.created_at, points: 0, refunded: false };
    if (r.reason === 'achat') { o.points = r.points; o.date = r.created_at; }
    else o.refunded = true;
    byOrder.set(r.order_id, o);
  }
  return [...byOrder.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/* ========== REFERRAL ========== */
// The customer's own code PARRAIN-XXXXXX, created by the database the first time (supabase/fidelite.sql)
async function rolfMyReferralCode() {
  if (!sbClient) return '';
  const { data, error } = await sbClient.rpc('my_referral_code');
  if (error) { console.error('referral code:', error); return ''; }
  return data || '';
}

/* ========== REVIEWS ========== */
// null = reviews could not be read (the page then keeps the ones written in its HTML)
async function rolfFetchReviews(productRef) {
  if (!sbClient) return null;
  const { data, error } = await sbClient
    .from('reviews')
    .select('id, rating, body, created_at, profiles(display_name)')
    .eq('product_ref', productRef)
    .order('created_at', { ascending: false });
  if (error) { console.error('fetch reviews:', error); return null; }
  return data || [];
}

async function rolfSubmitReview(productRef, rating, body) {
  rolfNeedClient();
  const session = await rolfGetSession();
  if (!session) throw new Error(document.documentElement.lang === 'nl' ? 'Log in om een review te schrijven.' : document.documentElement.lang === 'it' ? 'Accedi per lasciare una recensione.' : document.documentElement.lang === 'es' ? 'Inicia sesión para dejar una opinión.' : document.documentElement.lang === 'de' ? 'Melden Sie sich an, um eine Bewertung abzugeben.' : ROLF_LANG === 'en' ? 'Sign in to leave a review.' : 'Connectez-vous pour laisser un avis.');
  const { error } = await sbClient.from('reviews').insert({
    product_ref: productRef, rating, body, user_id: session.user.id,
  });
  if (error) {
    console.error('review:', error);
    if (/plusieurs avis/.test(error.message || '')) throw new Error(rolfFormMsg('reviewLimit'));
    if (String(body).length > 2000) throw new Error(rolfFormMsg('reviewLong'));
    throw new Error(rolfFormMsg('generic'));
  }
}
