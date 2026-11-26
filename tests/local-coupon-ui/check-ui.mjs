import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const rootPath = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(path.join(rootPath, 'package.json'));
const React = require('react');
const { build } = require('esbuild');
const output = mkdtempSync(path.join(tmpdir(), 'dropealy-landing-ui-'));
const bundle = path.join(output, 'components.cjs');
await build({
  stdin: {
    contents: 'export { CheckoutProvider, CheckoutContext } from "./src/components/CheckoutProvider.jsx"; export { default as Features } from "./src/components/Features.jsx";',
    resolveDir: rootPath, loader: 'jsx',
  },
  bundle: true, outfile: bundle, format: 'cjs', platform: 'node', jsx: 'automatic',
  plugins: [{ name: 'one-react-instance', setup(builder) {
    builder.onResolve({ filter: /^react(?:\/jsx-runtime)?$/ }, ({ path: name }) => ({ path: require.resolve(name), external: true }));
  } }],
});
const { CheckoutProvider, CheckoutContext, Features } = require(bundle);
const { act } = React;
const originals = Object.fromEntries(['window', 'document', 'navigator', 'Event', 'fetch', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
// React DOM detects browser event support when its module is loaded.
const bootstrapWindow = new Window();
Object.defineProperty(globalThis, 'window', { value: bootstrapWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: bootstrapWindow.document, configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', { value: bootstrapWindow.navigator, configurable: true, writable: true });
const { createRoot } = require('react-dom/client');
for (const key of ['window', 'document', 'navigator']) {
  if (originals[key]) Object.defineProperty(globalThis, key, originals[key]); else delete globalThis[key];
}
bootstrapWindow.close();
let win, host, root, current, fetches, opened, commits;
const checkout = code => `https://checkout.centerpag.com/pay/${code}?ref=a%2Fb&tag=1%262`;
const offer = (slug = 'fornecedor') => ({
  slug, version: 1, status: 'published', coupon: 'PRESENTE50',
  checkout: { starter: null, trial: checkout(`${slug}_T`), master: checkout(`${slug}_M`) },
  offer: {
    mode: 'coupon', coupon_enabled: true,
    normal: { trial_cents: 24700, master_cents: 49700 },
    discount: { ready: true, trial_cents: 19700, master_cents: 29700, master_installment_cents: 3790,
      checkout: { trial: checkout(`${slug}_TD`), master: checkout(`${slug}_MD`) } },
  },
});
const master = () => host.querySelector('.pricing-card--featured');
const price = () => master().querySelector('.pricing-card__price--master');
const trial = () => host.querySelector('.pricing-card:not(.pricing-card--featured)');
const normalized = element => element.textContent.replace(/\s+/g, ' ').trim();
const flush = async () => { await act(async () => { await new Promise(resolve => setImmediate(resolve)); }); };
function CheckoutObserver() {
  const state = React.useContext(CheckoutContext);
  React.useLayoutEffect(() => {
    commits.push({ status: state.status, pending: state.initialCouponPending,
      master: host.querySelector('.pricing-card__price--master')?.textContent,
      trial: host.querySelector('.pricing-card:not(.pricing-card--featured) .pricing-card__price')?.textContent,
      allText: host.textContent, applied: Boolean(host.querySelector('.coupon-applied-bar')) });
  });
  return null;
}
const normal = () => {
  assert.equal(price().querySelector('span').textContent, '12x de');
  assert.equal(price().querySelector('strong').textContent, 'R$ 49,90');
  assert.equal(price().classList.contains('pricing-card__price--promotional'), false);
  assert.equal(trial().querySelector('.pricing-card__price').classList.contains('pricing-card__price--promotional'), false);
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
  assert.match(normalized(master()), /ou R\$ 497 à vista/);
  assert.match(normalized(master()), /Total no parcelamento: R\$ 598,80/);
  assert.match(normalized(trial()), /R\$ 247/);
};
const discounted = (expected = 'R$ 37,90') => {
  assert.equal(price().querySelector('span').textContent, '12x de');
  assert.equal(price().querySelector('strong').textContent, expected);
  assert.equal(price().classList.contains('pricing-card__price--promotional'), true);
  assert.equal(trial().querySelector('.pricing-card__price').classList.contains('pricing-card__price--promotional'), true);
  assert.match(normalized(host.querySelector('.coupon-applied-bar')), /PRESENTE50/);
  assert.match(normalized(master()), /ou R\$ 297 à vista/);
  assert.match(normalized(trial()), /R\$ 197/);
};
const navigate = async url => { await act(async () => win.history.pushState({}, '', url)); await flush(); };
const mount = async (url = '/fornecedor?CUPOM=PRESENTE50') => {
  win.history.replaceState({}, '', url);
  await act(async () => root.render(React.createElement(React.StrictMode, null,
    React.createElement(CheckoutProvider, null, React.createElement(CheckoutObserver), React.createElement(Features)))));
  await flush();
};
const clearCouponInput = async () => {
  assert.equal([...host.querySelectorAll('button')].some(item => normalized(item) === 'Remover cupom'), false);
  assert.equal(host.querySelector('.coupon-control__clear'), null);
  await setInput('');
};
const couponForm = () => host.querySelector('form.coupon-control');
const couponGift = () => host.querySelector('.coupon-entry__gift');
const assertCouponHidden = () => {
  assert.equal(host.querySelector('.coupon-entry'), null);
  assert.equal(couponToggle(), undefined);
  assert.equal(couponForm(), null);
  assert.equal(host.querySelector('#dropealy-coupon'), null);
  assert.equal(couponGift(), null);
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
};
const couponToggle = () => [...host.querySelectorAll('button')].find(item => /tem um cupom ou indica[çc][ãa]o/i.test(normalized(item)));
const openCoupon = async () => {
  const toggle = couponToggle();
  assert.ok(toggle, 'Botão para informar cupom ou indicação presente');
  await act(async () => toggle.dispatchEvent(new win.MouseEvent('click', { bubbles: true })));
  await flush();
};
const submitCoupon = async () => {
  await act(async () => couponForm().dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const assertNormalLinks = (slug = 'fornecedor') => {
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout(`${slug}_M`));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout(`${slug}_T`));
};
const setInput = async value => {
  const input = host.querySelector('#dropealy-coupon');
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
};

beforeEach(() => {
  win = new Window({ url: 'https://www.dropealy.com/' });
  for (const [key, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, Event: win.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  current = offer(); fetches = []; opened = []; commits = [];
  globalThis.fetch = async (url, options) => {
    fetches.push({ url, options });
    if (current instanceof Error) throw current;
    return { ok: true, status: 200, json: async () => structuredClone(current) };
  };
  win.open = () => {
    const tabWindow = new Window();
    return { opener: win, document: tabWindow.document, location: { replace: href => opened.push(href) }, close: () => opened.push('closed') };
  };
  host = win.document.createElement('div');
  win.document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  await win.happyDOM.abort();
  win.close();
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
});
after(() => rmSync(output, { recursive: true, force: true }));

test('URL válida aplica a oferta aprovada e mostra parcelas reais no cartão Master', async () => {
  await mount();
  discounted();
  assert.match(normalized(master()), /Total no parcelamento: R\$ 454,80/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  assert.equal(couponToggle(), undefined);
  assert.equal(couponForm().hidden, false);
  assert.match(normalized(couponGift()), /CUPOM PRESENTE APLICADO/i);
  assert.match(normalized(couponGift()), /PRESENTE50/);
  assert.ok(fetches.every(item => item.options.credentials === 'omit' && item.options.cache === 'no-store'));
});

function cashOfferFixture(slug = 'fornecedor') {
  const data = offer(slug);
  data.offer.coupon_tier = 200;
  data.offer.discount.master_installment_cents = 2982;
  data.offer.discount.checkout = {
    trial: 'https://checkout.perfectpay.com.br/pay/TEST_TRIAL?ref=PPA25X5E',
    master: 'https://checkout.perfectpay.com.br/pay/TEST_MASTER?ref=PPA25X5D',
  };
  return data;
}

test('a página selecionada aplica o bloco publicado e mostra somente os dois preços à vista', async () => {
  current = cashOfferFixture();
  await mount('/fornecedor?utm_source=live');
  for (const url of ['/fornecedor?utm_source=live', '/fornecedor/?CUPOM=PRESENTE50']) {
    await navigate(url);
    assert.match(normalized(host.querySelector('.coupon-applied-bar')), /APLICADO/);
    assert.equal(price().querySelector('strong').textContent, 'R$ 297');
    assert.ok(price().classList.contains('pricing-card__price--cash'));
    assert.equal(trial().querySelector('.pricing-card__price strong').textContent, 'R$ 197');
    assert.equal(host.querySelector('#planos s'), null);
    assert.doesNotMatch(host.textContent, /12x de|Total no parcelamento|R\$ (?:29,82|357,84|497|247)/);
    for (const plan of ['trial', 'master']) {
      assert.equal(host.querySelector(`[data-checkout-plan="${plan}"]`).getAttribute('href'), current.offer.discount.checkout[plan]);
    }
  }
  assert.ok(commits.filter(c => c.status === 'loading').every(c => !/R\$/.test(c.master)));
});

test('o cupom aplicado acompanha a barra de endereço ao entrar, editar e reaplicar', async () => {
  current = cashOfferFixture();
  const historyLength = win.history.length;
  await mount('/fornecedor?utm_source=live#planos');
  const address = () => new URL(win.location.href);
  assert.equal(address().searchParams.get('CUPOM'), 'PRESENTE50');
  assert.equal(address().searchParams.get('utm_source'), 'live');
  assert.equal(address().hash, '#planos');
  await setInput('ERRADO');
  await submitCoupon();
  assert.equal(address().searchParams.has('CUPOM'), false);
  assert.equal(host.querySelector('#dropealy-coupon').value, 'ERRADO');
  await setInput('presente50');
  await submitCoupon();
  assert.equal(address().search, '?utm_source=live&CUPOM=PRESENTE50');
  assert.equal(address().hash, '#planos');
  assert.equal(win.history.length, historyLength);
  await navigate('/fornecedor/?cupom=presente50&x=1#planos');
  assert.equal(address().search, '?x=1&CUPOM=PRESENTE50');
  current.offer.coupon_enabled = false;
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  assert.equal(address().search, '?x=1');
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
});

test('outra atribuição, outro slug e um cupom explícito inválido não recebem o padrão da página', async () => {
  current = cashOfferFixture();
  await mount('/fornecedor?CUPOM=ERRADO');
  normal();
  await navigate('/fornecedor?coupon=PRESENTE50&cupom=PRESENTE50');
  normal();
  current.offer.discount.checkout.master = checkout('OUTRO_PARCEIRO');
  await navigate('/fornecedor/');
  normal();
  current = cashOfferFixture('outra-loja');
  await navigate('/outra-loja');
  normal();
  assert.equal(win.location.search, '');
  await navigate('/outra-loja?cupom=PRESENTE50');
  discounted('R$ 29,82');
  assert.ok(host.querySelector('#planos s'));
});

function startupFixture(outcome = { ok: true, data: structuredClone(current) }, pending = false) {
  let resolve;
  const record = { version: 1, slug: 'fornecedor', pathname: '/fornecedor', coupon: 'PRESENTE50',
    startedAt: Date.now(), consumed: false, status: pending ? 'pending' : 'settled',
    outcome: pending ? undefined : outcome };
  record.promise = pending ? new Promise(done => { resolve = value => {
    record.status = 'settled'; record.outcome = value; done(value);
  }; }) : Promise.resolve(outcome);
  win.__DROPEALY_PROMO_BOOTSTRAP__ = record;
  return { record, resolve };
}

test('resposta de head pronta inicia já com desconto na primeira pintura e não repete a consulta de montagem', async () => {
  const { record } = startupFixture();
  await mount();
  discounted();
  assert.equal(fetches.length, 0);
  assert.equal(record.consumed, true);
  assert.ok(commits.length > 0);
  assert.ok(commits.every(commit => commit.status === 'ready' && commit.applied));
  assert.ok(commits.every(commit => /37,90/.test(commit.master) && !/49,90/.test(commit.master)));
});

test('head pendente mostra estado neutro em preços e FAQ, usa uma promessa no StrictMode e aplica tudo junto', async () => {
  const { record, resolve } = startupFixture(undefined, true);
  await mount();
  assert.equal(fetches.length, 0);
  assert.equal(record.consumed, false);
  assert.match(normalized(price()), /Aplicando seu cupom/);
  assert.equal(price().getAttribute('aria-busy'), 'true');
  assert.doesNotMatch(host.textContent, /R\$ 247|R\$ 497|R\$ 49,90|R\$ 598,80/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), null);
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
  await act(async () => resolve({ ok: true, data: structuredClone(current) }));
  await flush();
  discounted();
  assert.equal(fetches.length, 0);
  assert.equal(record.consumed, true);
  assert.ok(commits.filter(commit => commit.status === 'loading').every(commit => commit.pending && !/R\$ 49,90/.test(commit.master)));
  assert.ok(commits.filter(commit => commit.status === 'ready').every(commit => commit.applied && /37,90/.test(commit.master)));
});

test('sem bootstrap, a consulta inicial lenta também esconde preços normais até validar o cupom da URL', async () => {
  const pending = [];
  globalThis.fetch = (url, options) => {
    fetches.push({ url, options });
    return new Promise(resolve => pending.push(resolve));
  };
  await mount();
  assert.match(normalized(price()), /Aplicando seu cupom/);
  assert.doesNotMatch(host.textContent, /R\$ 247|R\$ 497|R\$ 49,90|R\$ 598,80/);
  await act(async () => pending.forEach(resolve => resolve({ ok: true, status: 200, json: async () => structuredClone(current) })));
  await flush();
  discounted();
  assert.ok(commits.filter(commit => commit.status === 'ready').every(commit => commit.applied));
});

test('head pronto com cupom diferente ou permissão desligada mostra somente preços e destinos normais', async () => {
  current.offer.coupon_enabled = false;
  startupFixture();
  await mount();
  normal(); assertNormalLinks();
  assert.equal(fetches.length, 0);
  assert.ok(commits.every(commit => commit.status === 'ready' && !commit.applied));
});

test('bootstrap malformado bloqueia checkouts e uma nova montagem pode se recuperar com consulta fresca', async () => {
  const invalid = structuredClone(current); invalid.slug = 'outro';
  const { record } = startupFixture({ ok: true, data: invalid });
  await mount();
  assert.equal(record.consumed, true);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), null);
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
  await act(async () => root.unmount());
  root = createRoot(host);
  await mount();
  discounted();
  assert.ok(fetches.length > 0);
});

test('head de A abandonado em B não aplica resposta antiga ao voltar para A', async () => {
  const { record, resolve } = startupFixture(undefined, true);
  await mount();
  current = offer('outro-parceiro'); current.coupon = 'OUTRO';
  await navigate('/outro-parceiro?CUPOM=OUTRO');
  assert.equal(record.consumed, true);
  current = offer();
  const before = fetches.length;
  await navigate('/fornecedor?CUPOM=PRESENTE50');
  discounted();
  assert.ok(fetches.length > before);
  await act(async () => resolve({ ok: true, data: { ...structuredClone(current), slug: 'resposta-antiga' } }));
  await flush();
  discounted();
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
});

test('editar cupom vindo do head não é desfeito por foco ou rastreamento, e checkout reconfere dados atuais', async () => {
  startupFixture();
  await mount();
  await clearCouponInput();
  normal();
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  normal();
  await navigate('/fornecedor?CUPOM=PRESENTE50&utm_source=teste');
  normal();
  await setInput('PRESENTE50'); await submitCoupon();
  discounted();
  const before = fetches.length;
  current.offer.coupon_enabled = false;
  await act(async () => host.querySelector('[data-checkout-plan="master"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })));
  await flush();
  assert.ok(fetches.length > before);
  assert.deepEqual(opened, ['closed']);
  normal();
});

test('em outro parceiro sem cupom, carregamento lento preserva a apresentação normal', async () => {
  globalThis.fetch = (url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')), { once: true });
  });
  await mount('/outra-loja');
  assert.equal(host.querySelector('.pricing-card__price--loading'), null);
  assert.match(normalized(price()), /49,90/);
  assert.match(normalized(trial()), /R\$ 247/);
});

test('faixa compacta confirma o código aplicado e inteira leva aos planos, sem inventar prazo', async () => {
  await mount();
  const bar = host.querySelector('.coupon-applied-bar');
  assert.equal(bar.tagName, 'A');
  assert.equal(bar.getAttribute('href'), '#planos');
  assert.equal(bar.getAttribute('aria-label'), 'Cupom PRESENTE50 aplicado. Ver planos.');
  assert.equal(bar.querySelector('.coupon-applied-bar__label').textContent, 'Seu cupom');
  assert.equal(bar.querySelector('.coupon-applied-bar__code').textContent, 'PRESENTE50');
  assert.equal(bar.querySelector('.coupon-applied-bar__status').textContent, 'APLICADO');
  assert.equal(bar.querySelector('svg').getAttribute('aria-hidden'), 'true');
  assert.equal(bar.querySelector('a'), null);
  assert.doesNotMatch(normalized(bar), /expira|\d+:\d+|Ver planos/i);
  assert.equal(host.querySelector('#planos')?.id, 'planos');
  discounted();
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
});

test('faixa conserva o código completo em outra página, sem reaproveitar o cupom anterior', async () => {
  await mount();
  current = offer('outro-parceiro');
  current.coupon = 'CUPOMLONGO' + 'A'.repeat(20);
  await navigate(`/outro-parceiro?CUPOM=${current.coupon}`);
  const bar = host.querySelector('.coupon-applied-bar');
  assert.ok(bar);
  assert.equal(bar.querySelector('.coupon-applied-bar__code').textContent, current.coupon);
  assert.doesNotMatch(normalized(bar), /PRESENTE50/);
  assert.equal(bar.getAttribute('href'), '#planos');
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('outro-parceiro_MD'));
});

test('valor da parcela segue a configuração publicada, sem fixar o exemplo 29,90', async () => {
  current.offer.discount.master_installment_cents = 2990;
  await mount('/fornecedor?cupom=presente50');
  discounted('R$ 29,90');
  assert.match(normalized(master()), /Total no parcelamento: R\$ 358,80/);
});

test('parcela aprovada 29,82 mostra 12x, total 357,84 e opção à vista 297 no Master', async () => {
  current.offer.coupon_tier = 200;
  current.offer.discount.master_installment_cents = 2982;
  await mount('/fornecedor');
  normal();
  await openCoupon();
  await setInput('PRESENTE50');
  await submitCoupon();
  discounted('R$ 29,82');
  const header = price();
  assert.deepEqual([...header.children].map(el => el.tagName), ['SPAN', 'STRONG']);
  assert.equal(normalized(header.children[0]), '12x de');
  assert.equal(normalized(header.children[1]), 'R$ 29,82');
  const detail = master().querySelector('.pricing-card__detail');
  assert.match(normalized(detail), /^ou R\$ 297 à vista\s*[•·]\s*vitalício/);
  assert.equal(normalized(detail.querySelector('s')), 'R$ 497');
  assert.equal(detail.querySelector('s').getAttribute('aria-label'), 'Valor sem cupom: R$ 497');
  assert.match(normalized(master()), /Total no parcelamento: R\$ 357,84/);
  assert.doesNotMatch(normalized(master()), /R\$ 29,90|R\$ 37,90/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout('fornecedor_TD'));
  await clearCouponInput();
  normal();
  assertNormalLinks();
});

test('bloco 2.1 aplica somente seu cupom e checkout e mostra 12x 39,86 ou 397 à vista', async () => {
  current.coupon = 'PRESENTE100';
  current.offer.coupon_tier = 100;
  current.offer.discount.master_cents = 39700;
  current.offer.discount.master_installment_cents = 3986;
  current.offer.discount.checkout = { trial: checkout('TIER100_TRIAL'), master: checkout('TIER100_MASTER') };
  await mount('/fornecedor');
  normal();
  assertNormalLinks();
  await openCoupon();
  await setInput('PRESENTE200');
  await submitCoupon();
  normal();
  assertNormalLinks();
  await setInput('  presente100  ');
  await submitCoupon();
  assert.equal(price().querySelector('span').textContent, '12x de');
  assert.equal(price().querySelector('strong').textContent, 'R$ 39,86');
  assert.match(normalized(master()), /ou R\$ 397 à vista/);
  assert.match(normalized(master()), /Total no parcelamento: R\$ 478,32/);
  assert.match(normalized(trial()), /R\$ 197/);
  assert.match(normalized(host.querySelector('.coupon-applied-bar')), /PRESENTE100/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('TIER100_MASTER'));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout('TIER100_TRIAL'));
  await act(async () => host.querySelector('[data-checkout-plan="master"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })));
  await flush();
  assert.deepEqual(opened, [checkout('TIER100_MASTER')]);
  await clearCouponInput();
  normal();
  assertNormalLinks();
});

test('bloco 2.1 legado com parcela nula mantém 397 à vista sem inventar 12x', async () => {
  current.coupon = 'PRESENTE100';
  current.offer.coupon_tier = 100;
  current.offer.discount.master_cents = 39700;
  current.offer.discount.master_installment_cents = null;
  await mount('/fornecedor?cupom=PRESENTE100');
  assert.equal(price().querySelector('span'), null);
  assert.equal(price().querySelector('strong').textContent, 'R$ 397');
  assert.match(normalized(master()), /À vista · Acesso vitalício/);
  assert.doesNotMatch(normalized(master()), /Total no parcelamento/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
});

test('bloco 2.1 com parcela diferente da confirmada bloqueia os dois checkouts', async () => {
  current.offer.coupon_tier = 100;
  current.offer.discount.master_cents = 39700;
  current.offer.discount.master_installment_cents = 3985;
  await mount();
  assert.match(host.textContent, /Planos temporariamente indisponíveis/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), null);
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), null);
  assert.equal(host.querySelector('.coupon-applied-bar'), null);
});

test('sem parâmetro mantém os preços normais; editar o código aplicado restaura os links normais sem botão de remoção', async () => {
  await mount('/fornecedor');
  normal();
  assertNormalLinks();
  assert.equal(couponToggle().getAttribute('aria-expanded'), 'false');
  assert.ok(!couponForm() || couponForm().hidden);
  assert.equal(couponGift(), null);
  assert.equal(couponToggle().getAttribute('aria-controls'), 'dropealy-coupon-panel');
  await openCoupon();
  assert.equal(couponToggle(), undefined);
  assert.equal(couponForm().hidden, false);
  assert.equal(couponForm().querySelector('label:not(.sr-only)'), null);
  assert.equal(host.querySelector('#dropealy-coupon').getAttribute('placeholder'), 'Digite seu cupom');
  assert.equal(normalized(couponForm().querySelector('button[type="submit"]')), 'APLICAR');
  assert.equal(host.querySelector('.coupon-control__promotion'), null);
  assert.equal(couponGift(), null);
  await setInput('presente50');
  await submitCoupon();
  discounted();
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout('fornecedor_TD'));
  await clearCouponInput();
  normal();
  assertNormalLinks();
});

test('apagar o código não é desfeito por parâmetros de rastreamento; nova intenção explícita reaplica', async () => {
  await mount();
  discounted();
  await clearCouponInput();
  await navigate('/fornecedor?CUPOM=PRESENTE50&utm_source=nova');
  normal();
  await navigate('/fornecedor?CUPOM=OUTRO');
  normal();
  assert.match(host.textContent, /cupom informado não é válido/);
  await navigate('/fornecedor?CUPOM=PRESENTE50');
  discounted();
});

test('bloco 2.0 oculta toda a entrada de cupom mesmo com identificador publicado e CUPOM na URL', async () => {
  current.offer.mode = 'standard';
  current.offer.coupon_enabled = false;
  await mount();
  normal();
  assertNormalLinks();
  assertCouponHidden();
  assert.doesNotMatch(host.textContent, /cupom não está disponível nesta página|cupom informado não é válido|valores normais foram mantidos/i);
});

test('home ignora cupom e mantém o preço normal', async () => {
  await mount('/?CUPOM=PRESENTE50');
  normal();
  assert.equal(fetches.length, 0);
  assert.equal(host.querySelector('.coupon-control'), null);
});

test('oferta antiga à vista continua válida sem inventar parcelamento', async () => {
  delete current.offer.discount.master_installment_cents;
  await mount();
  assert.equal(price().querySelector('span'), null);
  assert.equal(price().querySelector('strong').textContent, 'R$ 297');
  assert.equal(price().classList.contains('pricing-card__price--promotional'), true);
  assert.equal(trial().querySelector('.pricing-card__price').classList.contains('pricing-card__price--promotional'), true);
  assert.match(normalized(host.querySelector('.coupon-applied-bar')), /PRESENTE50/);
  assert.match(normalized(master()), /À vista · Acesso vitalício/);
  assert.doesNotMatch(normalized(master()), /Total no parcelamento/);
});

test('revalidação de permissão revogada remove o desconto sem reaplicar a URL antiga', async () => {
  await mount();
  discounted();
  current.offer.coupon_enabled = false;
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  normal();
  assert.match(host.textContent, /planos foram atualizados/);
  assert.equal(couponGift(), null);
});

test('mudança de parcela aprovada invalida o desconto anterior e exige nova aplicação', async () => {
  await mount();
  discounted();
  current.offer.discount.master_installment_cents = 2990;
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  normal();
  assert.match(host.textContent, /planos foram atualizados/);
  assert.equal(couponGift(), null);
});

test('navegação para outro parceiro não mantém cupom nem checkouts do parceiro anterior', async () => {
  await mount();
  discounted();
  current = offer('outro-parceiro');
  current.coupon = 'OUTRO10';
  await navigate('/outro-parceiro?CUPOM=PRESENTE50');
  normal();
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('outro-parceiro_M'));
  assert.match(host.textContent, /cupom informado não é válido/);
});

test('compra reconfere a oferta e preserva exatamente o checkout promocional do parceiro', async () => {
  await mount();
  await act(async () => host.querySelector('[data-checkout-plan="master"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })));
  await flush();
  assert.deepEqual(opened, [checkout('fornecedor_MD')]);
});

test('falha ao reconferir bloqueia a compra e não preserva o desconto antigo', async () => {
  await mount();
  discounted();
  current = new Error('offline');
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  normal();
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), null);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('aria-disabled'), 'true');
});


test('cupom aplicado mantém entrada simples e presente, sem botão de remoção; editar oculta o presente', async () => {
  await mount();
  const form = couponForm();
  const input = host.querySelector('#dropealy-coupon');
  discounted();
  assert.equal(couponToggle(), undefined);
  assert.equal(input.value, 'PRESENTE50');
  assert.equal(input.getAttribute('placeholder'), 'Digite seu cupom');
  assert.equal(normalized(form.querySelector('button[type="submit"]')), 'APLICAR');
  assert.equal(form.querySelector('label:not(.sr-only)'), null);
  assert.equal(host.querySelector('.coupon-control__promotion'), null);
  assert.match(normalized(couponGift()), /CUPOM PRESENTE APLICADO.*PRESENTE50/i);
  assert.doesNotMatch(normalized(couponGift()), /compra realizada|pagamento aprovado|cupom comprado/i);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  await clearCouponInput();
  assert.equal(couponGift(), null);
  assert.equal(couponForm(), form);
  assert.equal(host.querySelector('#dropealy-coupon'), input);
  assert.equal(input.value, '');
  normal();
  assertNormalLinks();
});

test('cupom manual aprovado com preços de 197 e 297 à vista não inventa parcelas', async () => {
  current.offer.discount.master_installment_cents = null;
  await mount('/fornecedor');
  normal();
  await openCoupon();
  await setInput('  presente50  ');
  await submitCoupon();
  assert.equal(price().querySelector('span'), null);
  assert.equal(price().querySelector('strong').textContent, 'R$ 297');
  assert.equal(price().classList.contains('pricing-card__price--promotional'), true);
  assert.equal(trial().querySelector('.pricing-card__price').classList.contains('pricing-card__price--promotional'), true);
  assert.match(normalized(host.querySelector('.coupon-applied-bar')), /PRESENTE50/);
  assert.match(normalized(trial()), /R\$ 197/);
  assert.doesNotMatch(normalized(master()), /Total no parcelamento/);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout('fornecedor_TD'));
  await clearCouponInput();
  normal();
  assertNormalLinks();
});

test('cupom inválido não altera preços nem destinos do parceiro', async () => {
  await mount('/fornecedor?CUPOM=INVALIDO');
  normal();
  assertNormalLinks();
  assert.match(host.textContent, /cupom informado não é válido/);
  if (!couponForm() || couponForm().hidden) await openCoupon();
  await setInput('INVALIDO');
  await submitCoupon();
  normal();
  assertNormalLinks();
  assert.match(normalized(couponForm()), /cupom não é válido/);
  assert.equal(couponGift(), null);
});

test('ofc legado sem bloco 2.1 oculta o cupom publicado inclusive quando aparece na URL', async () => {
  current = offer('ofc');
  delete current.offer;
  current.checkout.starter = checkout('ofc_S');
  await mount('/ofc?CUPOM=PRESENTE50');
  normal();
  assertNormalLinks('ofc');
  assertCouponHidden();
  assert.doesNotMatch(host.textContent, /cupom não está disponível nesta página|cupom informado não é válido|valores normais foram mantidos/i);
});

test('permissão desligada aceita digitar e aplicar, sem alterar preço via URL nem criar presente', async () => {
  current.offer.coupon_enabled = false;
  await mount();
  normal();
  assertNormalLinks();
  if (!couponForm() || couponForm().hidden) await openCoupon();
  assert.equal(couponGift(), null);
  assert.equal(host.querySelector('#dropealy-coupon').disabled, false);
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, false);
  await setInput('PRESENTE50');
  const before = fetches.length;
  await submitCoupon();
  assert.ok(fetches.length > before, 'APLICAR reconfere a permissão publicada');
  normal();
  assertNormalLinks();
});

test('APLICAR reconhece permissão recém-habilitada na mesma publicação sem recarregar', async () => {
  current.offer.coupon_enabled = false;
  await mount('/fornecedor');
  await openCoupon();
  normal();
  assert.equal(host.querySelector('#dropealy-coupon').disabled, false);
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, true);
  await setInput('presente50');
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, false);
  const before = fetches.length;
  current.offer.coupon_enabled = true;
  await submitCoupon();
  assert.ok(fetches.length > before, 'APLICAR busca a aprovação atual');
  discounted();
  assert.match(normalized(couponGift()), /CUPOM PRESENTE APLICADO.*PRESENTE50/i);
  assert.equal(host.querySelector('[data-checkout-plan="master"]').getAttribute('href'), checkout('fornecedor_MD'));
  assert.equal(host.querySelector('[data-checkout-plan="trial"]').getAttribute('href'), checkout('fornecedor_TD'));
});

test('reconferência em andamento mantém digitação e bloqueia somente APLICAR até responder', async () => {
  await mount('/fornecedor');
  await openCoupon();
  await setInput('PRESENTE50');
  let release;
  globalThis.fetch = async (url, options) => {
    fetches.push({ url, options });
    return await new Promise(resolve => { release = () => resolve({ ok: true, status: 200, json: async () => structuredClone(current) }); });
  };
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  assert.equal(host.querySelector('#dropealy-coupon').disabled, false);
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, true);
  await setInput('OUTRO');
  assert.equal(host.querySelector('#dropealy-coupon').value, 'OUTRO');
  assert.equal(couponGift(), null);
  await act(async () => release());
  await flush();
  assert.equal(host.querySelector('#dropealy-coupon').value, 'OUTRO');
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, false);
  normal();
  assertNormalLinks();
});

test('editar durante APLICAR impede que a resposta aprove o código antigo', async () => {
  await mount('/fornecedor');
  await openCoupon();
  await setInput('PRESENTE50');
  let release;
  globalThis.fetch = async (url, options) => {
    fetches.push({ url, options });
    return await new Promise(resolve => { release = () => resolve({ ok: true, status: 200, json: async () => structuredClone(current) }); });
  };
  await submitCoupon();
  assert.equal(host.querySelector('#dropealy-coupon').disabled, false);
  assert.equal(couponForm().querySelector('button[type="submit"]').disabled, true);
  await setInput('OUTRO');
  await act(async () => release());
  await flush();
  assert.equal(host.querySelector('#dropealy-coupon').value, 'OUTRO');
  assert.equal(couponGift(), null);
  normal();
  assertNormalLinks();
});

test('trocar publicação de bloco 2.1 para 2.0 remove entrada, presente e barra e restaura preços', async () => {
  await mount();
  discounted();
  current.offer.mode = 'standard';
  current.offer.coupon_enabled = false;
  await act(async () => win.dispatchEvent(new win.Event('focus')));
  await flush();
  normal();
  assertNormalLinks();
  assertCouponHidden();
});

test('navegar para parceiro no bloco 2.0 não reaproveita entrada nem cupom do anterior', async () => {
  await mount();
  discounted();
  current = offer('outro-parceiro');
  current.offer.mode = 'standard';
  current.offer.coupon_enabled = false;
  await navigate('/outro-parceiro?CUPOM=PRESENTE50');
  normal();
  assertNormalLinks('outro-parceiro');
  assertCouponHidden();
  assert.doesNotMatch(host.textContent, /cupom não está disponível nesta página|cupom informado não é válido|valores normais foram mantidos/i);
});

test('página padrão sem identificador publicado não mostra controle de cupom', async () => {
  current.offer.mode = 'standard';
  current.offer.coupon_enabled = false;
  current.coupon = null;
  current.offer.discount = { ready: false, trial_cents: null, master_cents: null, checkout: { trial: null, master: null } };
  await mount('/fornecedor');
  normal();
  assertNormalLinks();
  assert.equal(couponToggle(), undefined);
  assert.equal(couponForm(), null);
});

test('CSS mantém o prefixo branco e mostra os valores promocionais dos dois planos em verde', () => {
  const css = readFileSync(path.join(rootPath, 'src/index.css'), 'utf8');
  assert.match(css, /\.pricing-card__price span\s*\{[^}]*color:\s*#fff;/);
  assert.match(css, /\.pricing-card__price--master strong\s*\{\s*color:\s*#ffeb78;/);
  assert.match(css, /\.pricing-card__price\.pricing-card__price--promotional strong\s*\{\s*color:\s*#4ade80;/);
});

