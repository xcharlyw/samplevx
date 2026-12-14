// SampleVX MCP consent page. Everything is checked again on the server (/oauth/consent); this page only collects input.
// User-visible text is written with textContent, never innerHTML.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var q = new URLSearchParams(location.search);
  var params = {};
  ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'scope', 'state', 'resource'].forEach(function (k) {
    if (q.has(k)) params[k] = q.get(k);
  });
  var mfa = null;

  function show(msg) { var e = $('error'); e.textContent = msg; e.hidden = !msg; }
  function busy(on) { ['go', 'deny', 'mfaGo', 'mfaDeny'].forEach(function (id) { $(id).disabled = on; }); }
  function call(body) {
    return fetch('/oauth/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', cache: 'no-store', body: JSON.stringify(Object.assign({ params: params }, body)) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
  }
  function go(res) {
    if (res.j && res.j.redirect) { location.replace(res.j.redirect); return true; }
    return false;
  }
  function fail(res) { busy(false); show((res.j && res.j.message) || 'Das hat nicht geklappt. Bitte noch einmal versuchen.'); }

  call({ step: 'inspect' }).then(function (res) {
    if (go(res)) return;
    if (!res.ok) { $('lead').textContent = ''; show((res.j && res.j.message) || 'Ungültige Anfrage.'); return; }
    $('lead').textContent = '„' + res.j.client_name + '“ möchte sich mit deinem SampleVX-Konto verbinden (Rücksprung zu ' + res.j.redirect_host + ').';
    var li = document.createElement('li'); li.textContent = 'Lesen: deine Projekt-Entwürfe, Packs, dein Community-Profil';
    $('scopes').appendChild(li);
    $('writeRow').hidden = !res.j.wants_write;
    $('login').hidden = false;
  }).catch(function () { $('lead').textContent = ''; show('Keine Verbindung. Bitte später noch einmal.'); });

  $('login').addEventListener('submit', function (e) {
    e.preventDefault(); show(''); busy(true);
    call({ step: 'login', email: $('email').value, password: $('password').value, write: $('write').checked && !$('writeRow').hidden })
      .then(function (res) {
        if (go(res)) return;
        if (res.ok && res.j.mfa_required) { mfa = { access_token: res.j.access_token, factor_id: res.j.factor_id }; $('password').value = ''; $('login').hidden = true; $('mfa').hidden = false; busy(false); $('code').focus(); return; }
        fail(res);
      }).catch(function () { fail(null); });
  });
  $('mfa').addEventListener('submit', function (e) {
    e.preventDefault(); show(''); busy(true);
    call({ step: 'mfa', write: $('write').checked && !$('writeRow').hidden, mfa: { access_token: mfa.access_token, factor_id: mfa.factor_id, code: $('code').value } })
      .then(function (res) { if (!go(res)) fail(res); }).catch(function () { fail(null); });
  });
  function deny() { busy(true); call({ step: 'deny' }).then(function (res) { if (!go(res)) fail(res); }).catch(function () { fail(null); }); }
  $('deny').addEventListener('click', deny);
  $('mfaDeny').addEventListener('click', deny);
})();
