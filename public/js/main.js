(function () {
  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';

  // ---- Search autocomplete (AJAX + LIKE query on the server) ----
  var input = document.getElementById('search-input');
  var box = document.getElementById('suggestions');
  var timer;
  if (input && box) {
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 2) { box.classList.add('d-none'); return; }
      timer = setTimeout(function () {
        fetch('/api/search?q=' + encodeURIComponent(q))
          .then(function (r) { return r.json(); })
          .then(function (rows) {
            box.innerHTML = '';
            if (!rows.length) { box.classList.add('d-none'); return; }
            rows.forEach(function (p) {
              var a = document.createElement('a');
              a.className = 'list-group-item list-group-item-action d-flex justify-content-between';
              a.href = '/product/' + p.id;
              var n = document.createElement('span'); n.textContent = p.name;       // textContent = XSS safe
              var pr = document.createElement('small'); pr.className = 'text-muted'; pr.textContent = 'SAR ' + Number(p.price).toFixed(2);
              a.appendChild(n); a.appendChild(pr); box.appendChild(a);
            });
            box.classList.remove('d-none');
          }).catch(function () { box.classList.add('d-none'); });
      }, 250);
    });
    document.addEventListener('click', function (e) { if (!box.contains(e.target) && e.target !== input) box.classList.add('d-none'); });
  }

  // ---- Confirm dialogs for delete forms ----
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!confirm(f.getAttribute('data-confirm'))) e.preventDefault(); });
  });

  // ---- Client-side password match check (server validates again) ----
  var pw = document.getElementById('password'), cpw = document.getElementById('confirm_password');
  if (pw && cpw) {
    var check = function () { cpw.setCustomValidity(pw.value === cpw.value ? '' : 'Passwords do not match'); };
    pw.addEventListener('input', check); cpw.addEventListener('input', check);
  }

  // ---- Admin: AI description generator ----
  var gen = document.getElementById('gen-desc');
  if (gen) {
    gen.addEventListener('click', function () {
      var name = document.getElementById('p-name').value;
      var sel = document.getElementById('p-category');
      var category = sel.selectedIndex > 0 ? sel.options[sel.selectedIndex].text : '';
      var msg = document.getElementById('gen-msg');
      msg.textContent = 'Generating...';
      fetch('/admin/api/generate-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ name: name, category: category })
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.description) { document.getElementById('p-desc').value = d.description; msg.textContent = 'Generated (' + d.source + '). You can edit the text.'; }
        else msg.textContent = d.error || 'Could not generate.';
      }).catch(function () { msg.textContent = 'Could not generate.'; });
    });
  }

  // ---- Chatbot widget ----
  var toggle = document.getElementById('chat-toggle'), chat = document.getElementById('chat-box');
  if (toggle && chat) {
    var list = document.getElementById('chat-messages'), form = document.getElementById('chat-form'), field = document.getElementById('chat-input');
    var add = function (text, who) {
      var d = document.createElement('div'); d.className = 'msg ' + who; d.textContent = text; list.appendChild(d); list.scrollTop = list.scrollHeight;
    };
    add('Hi! Ask me about shipping, payment, returns, coupons or your orders.', 'bot');
    toggle.addEventListener('click', function () { chat.classList.toggle('d-none'); });
    document.getElementById('chat-close').addEventListener('click', function () { chat.classList.add('d-none'); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var m = field.value.trim(); if (!m) return;
      add(m, 'me'); field.value = '';
      fetch('/api/chat?msg=' + encodeURIComponent(m)).then(function (r) { return r.json(); })
        .then(function (d) { add(d.reply, 'bot'); }).catch(function () { add('Sorry, something went wrong.', 'bot'); });
    });
  }
})();
