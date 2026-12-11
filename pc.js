'use strict';

// ════════════════════════════════════════════════ Gestione PC
//
// I PC delle commesse da far preparare internamente: per ognuno le commesse (anche
// più di una, «26xxx + 26yyy»: un PC per due commesse), il cliente, il software da
// installare, lo stato della preparazione, le lingue del PC se non è solo italiano,
// l'hardware, le note e il mese di consegna.
//
// Il codice è pubblico: qui non c'è nessun dato. L'elenco sta solo nel file
// «App gestione R&D/pc_commesse.json» sul OneDrive di chi si collega, e i PC che
// c'erano nel foglio Excel si portano dentro con «Importa da Excel» (copia e incolla
// delle righe). Le righe si trascinano: si cambia l'ordine dentro il mese («ordine», un
// numero per PC: chi non l'ha ancora sta in cima, dal numero di commessa più alto) o
// si spostano in un altro mese. Si sincronizza come i laser: si unisce PC per PC, vince il
// «modificato» più recente, e un'eliminazione vince sulle versioni più vecchie.
//
// { versione: 1,
//   pc: [ { id, commesse, cliente, software: [..], stato, lingue: [..], hardware, note,
//           consegna: "AAAA-MM", ordine, stornata, creato, modificato } ],
//   eliminati: [ { id, quando } ] }

const PC_CONFIG = {
  percorso: 'App gestione R&D/pc_commesse.json'
};

const pcCommesse = (() => {
  const CHIAVE = 'rd.pc.v1';
  const CHIAVE_FILTRO = 'rd.pc.nascondiFatti';
  const TIENI_ELIMINATI_GIORNI = 180;

  // Gli stati della preparazione, nell'ordine in cui di solito si passa. Il file ne
  // può avere altri: si mostrano e si possono scegliere lo stesso.
  const STATI = ['Da ordinare', 'Attesa materiale', 'Attesa preparazione', 'Pronto Tiesse', 'Pronto OS', 'Installato'];
  const SOFTWARE = ['TS-Vision', 'Supervisore', 'SW 4.0', 'Laser', 'TS-Simulator'];
  // Le lingue più frequenti; nessuna vuol dire solo italiano. Se ne possono aggiungere.
  const LINGUE = ['Inglese', 'Spagnolo', 'Portoghese (Brasile)'];
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
    'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  const $ = id => document.getElementById(id);
  const el = (tag, classe, testo) => {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (testo != null) e.textContent = testo;
    return e;
  };
  const testo = v => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
  const chiaro = t => testo(t).toLocaleLowerCase('it');
  const nuovoId = () => (window.crypto && crypto.randomUUID
    ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  // ─────────────── i dati

  const elenco = v => [...new Set((Array.isArray(v) ? v : testo(v).split(/[,;\n]/)).map(testo).filter(Boolean))];

  function normalizza(r) {
    if (!r || typeof r !== 'object') return null;
    const adesso = new Date().toISOString();
    const software = (Array.isArray(r.software) ? r.software : testo(r.software).split(/[,;\n]/))
      .map(testo).filter(Boolean);
    return {
      ...r,
      id: testo(r.id) || nuovoId(),
      commesse: testo(r.commesse),
      cliente: testo(r.cliente),
      software: [...new Set(software)],
      stato: testo(r.stato),
      // Nessuna lingua = solo italiano. Il vecchio campo «lingua» (una sola) diventa la lista.
      lingue: elenco(Array.isArray(r.lingue) ? r.lingue : [r.lingua]),
      lingua: undefined,
      hardware: testo(r.hardware),
      note: testo(r.note),
      consegna: /^\d{4}-\d{2}$/.test(testo(r.consegna)) ? testo(r.consegna) : '',
      ordine: Number.isFinite(r.ordine) ? r.ordine : undefined,
      stornata: r.stornata === true,
      creato: testo(r.creato) || adesso,
      modificato: testo(r.modificato) || adesso
    };
  }

  function leggiContenuto(d) {
    if (!d || !Array.isArray(d.pc)) throw new Error('non è un file dei PC');
    return {
      versione: 1,
      pc: d.pc.map(normalizza).filter(Boolean),
      eliminati: (Array.isArray(d.eliminati) ? d.eliminati : [])
        .filter(t => t && typeof t.id === 'string' && typeof t.quando === 'string')
        .map(t => ({ id: t.id, quando: t.quando }))
    };
  }

  const vuoti = () => ({ versione: 1, pc: [], eliminati: [] });

  function carica() {
    let t = null;
    try {
      t = localStorage.getItem(CHIAVE);
      return t ? leggiContenuto(JSON.parse(t)) : vuoti();
    } catch (e) {
      if (t) { try { localStorage.setItem(CHIAVE + '.illeggibile', t); } catch (_) {} }
      return vuoti();
    }
  }

  let dati = carica();

  function salvaLocale() {
    try { localStorage.setItem(CHIAVE, JSON.stringify(dati)); return true; } catch (e) {
      mostraMessaggio('Salvataggio non riuscito: ' + e.message);
      return false;
    }
  }

  function salva() {
    if (salvaLocale()) onedrive.modificato();
  }

  function unisci(a, b) {
    const pc = new Map();
    for (const p of [...a.pc, ...b.pc]) {
      const c = pc.get(p.id);
      if (!c || p.modificato > c.modificato) pc.set(p.id, p);
    }
    const eliminati = new Map();
    for (const t of [...a.eliminati, ...b.eliminati]) {
      const c = eliminati.get(t.id);
      if (!c || t.quando > c.quando) eliminati.set(t.id, t);
    }
    const limite = new Date(Date.now() - TIENI_ELIMINATI_GIORNI * 864e5).toISOString();
    for (const [id, t] of eliminati) {
      const p = pc.get(id);
      if (p && p.modificato > t.quando) eliminati.delete(id);
      else { pc.delete(id); if (t.quando < limite) eliminati.delete(id); }
    }
    const perId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
    return { versione: 1, pc: [...pc.values()].sort(perId), eliminati: [...eliminati.values()].sort(perId) };
  }

  const uguali = (x, y) => JSON.stringify(unisci(x, vuoti())) === JSON.stringify(unisci(y, vuoti()));

  async function sincronizza({ leggiFile, scriviFile }) {
    for (let tentativo = 0; tentativo < 4; tentativo++) {
      const f = await leggiFile(PC_CONFIG.percorso);
      let remoto = null;
      if (f) {
        try { remoto = leggiContenuto(JSON.parse(f.testo)); } catch (e) {
          throw new Error(`pc_commesse.json non leggibile: ${e.message}`);
        }
      }
      const unito = unisci(dati, remoto || vuoti());
      if (!uguali(unito, dati)) { dati = unito; salvaLocale(); disegna(); }
      if (!remoto || !uguali(unito, remoto)) {
        // Un file nuovo si crea solo se c'è qualcosa da metterci.
        if (!remoto && unito.pc.length === 0 && unito.eliminati.length === 0) return;
        if (!await scriviFile(PC_CONFIG.percorso, JSON.stringify(unito, null, 2), f && f.eTag)) continue;
      }
      return;
    }
    throw new Error('il file dei PC su OneDrive continua a cambiare, riprova tra poco');
  }

  // ─────────────── mesi e stati

  function nomeMese(m) {
    if (!m) return 'Senza data di consegna';
    const [y, mm] = m.split('-').map(Number);
    const n = MESI[mm - 1] || '?';
    return `${n.charAt(0).toUpperCase() + n.slice(1)} ${y}`;
  }

  /** «luglio 2026», «07/2026», «2026-07», «lug 26»… → «2026-07», o '' se non si capisce. */
  function leggiMese(t) {
    const s = chiaro(t);
    if (!s) return '';
    let m = /^(\d{4})-(\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`;
    m = /^(?:\d{1,2}[/.-])?(\d{1,2})[/.-](\d{2,4})$/.exec(s);
    if (m) return `${m[2].length === 2 ? '20' + m[2] : m[2]}-${m[1].padStart(2, '0')}`;
    m = /([a-zà]+)\.?\s*'?(\d{2,4})/.exec(s);
    if (m) {
      const i = MESI.findIndex(x => x.startsWith(m[1].slice(0, 3)));
      if (i >= 0) return `${m[2].length === 2 ? '20' + m[2] : m[2]}-${String(i + 1).padStart(2, '0')}`;
    }
    return '';
  }

  function classeStato(stato) {
    const s = chiaro(stato);
    if (s.startsWith('installat')) return 'fatto';
    if (s.startsWith('pronto')) return 'pronto';
    if (s.startsWith('da ordinare') || s.startsWith('attesa')) return 'aperto';
    return '';
  }
  const fatto = p => p.stornata || classeStato(p.stato) === 'fatto';

  const usati = campo => [...new Set(dati.pc.map(p => p[campo]).flat().map(testo).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'it'));

  // ─────────────── la lista

  const confronto = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });
  const ordine = p => (Number.isFinite(p.ordine) ? p.ordine : -Infinity);
  // Dai mesi più recenti ai meno recenti, in cima quelli ancora senza data; dentro il
  // mese l'ordine dato trascinando, e chi non l'ha ha in cima dalla commessa più alta.
  const perPosizione = (a, b) => (b.consegna || '9999').localeCompare(a.consegna || '9999') ||
    (ordine(a) === ordine(b) ? 0 : ordine(a) - ordine(b)) || confronto.compare(b.commesse, a.commesse);
  let nascondiFatti = (() => { try { return localStorage.getItem(CHIAVE_FILTRO) === '1'; } catch (_) { return false; } })();

  function corrisponde(p, q) {
    if (!q) return true;
    return [p.commesse, p.cliente, p.stato, p.hardware, p.note, ...p.software, ...p.lingue]
      .some(v => chiaro(v).includes(q));
  }

  // Sul PC la tabella si modifica sul posto, cella per cella, come un foglio; sul
  // telefono una riga apre la scheda.
  const tabella = window.matchMedia('(min-width: 761px)');
  let ridisegnaDopo = false;
  const inModifica = () => {
    const a = document.activeElement;
    return !!a && $('pc-lista').contains(a) && a.matches('[contenteditable], input');
  };

  function disegna() {
    if (!$('vista-pc')) return;
    // Mentre si scrive in una cella non si ridisegna (arriva magari una sincronizzazione):
    // si rimanda a quando si esce dalla tabella.
    if (inModifica()) { ridisegnaDopo = true; disegnaConti(); return; }
    // Né mentre si trascina una riga: si ridisegna quando la si lascia.
    if (trascina) { disegnaConti(); return; }
    disegnaConti();
    const dl = $('pc-sw-usati');
    dl.replaceChildren(...[...new Set([...SOFTWARE, ...usati('software')])].map(v => { const o = el('option'); o.value = v; return o; }));
    $('pc-lingue-usate').replaceChildren(...[...new Set([...LINGUE, ...usati('lingue')])].map(v => { const o = el('option'); o.value = v; return o; }));
    const q = chiaro($('pc-cerca').value);
    const tutti = dati.pc;
    const visibili = tutti.filter(p => corrisponde(p, q) && !(nascondiFatti && fatto(p))).sort(perPosizione);

    $('pc-nascondi').checked = nascondiFatti;
    const lista = $('pc-lista');
    lista.replaceChildren();
    const vuoto = $('pc-vuoto');
    vuoto.hidden = visibili.length > 0;
    vuoto.replaceChildren();
    if (!visibili.length) {
      vuoto.append(el('b', null, tutti.length ? 'Nessun risultato' : 'Nessun PC registrato'),
        tutti.length ? 'Niente corrisponde alla ricerca o al filtro.'
          : 'Aggiungi il primo con il pulsante +, oppure importa le righe dal foglio Excel.');
    }

    let mese = null, gruppo = null;
    for (const p of visibili) {
      if (p.consegna !== mese || !gruppo) {
        mese = p.consegna;
        const sezione = el('section', 'pc-mese' + (mese === meseAttuale() ? ' corrente' : ''));
        sezione.dataset.mese = mese;
        const quanti = visibili.filter(x => x.consegna === mese).length;
        const h = el('h2');
        h.append(nomeMese(mese), el('span', 'pc-conto', ` · ${quanti} PC`));
        if (mese === meseAttuale()) h.append(el('span', 'questo-mese', 'questo mese'));
        sezione.append(h);
        gruppo = el('div', 'pc-gruppo');
        sezione.append(gruppo);
        lista.append(sezione);
      }
      gruppo.append(riga(p));
    }
    // Si centra una volta sola, appena c'è qualcosa da centrare (i dati possono
    // arrivare da OneDrive dopo l'apertura).
    if (daCentrare && $('vista-pc').offsetParent && centraMeseAttuale()) daCentrare = false;
  }

  /** I conti in alto: quanti, e quanti ancora da fare per stato. */
  function disegnaConti() {
    const tutti = dati.pc;
    const conti = $('pc-conti');
    conti.replaceChildren();
    const b = t => el('b', null, String(t));
    const aperti = tutti.filter(p => !fatto(p));
    conti.append(b(tutti.length), tutti.length === 1 ? ' PC' : ' PC');
    const perStato = new Map();
    for (const p of aperti) perStato.set(p.stato || 'senza stato', (perStato.get(p.stato || 'senza stato') || 0) + 1);
    for (const [s, n] of [...perStato.entries()].sort((x, y) => STATI.indexOf(x[0]) - STATI.indexOf(y[0]))) {
      conti.append(' · ', b(n), ' ' + chiaro(s));
    }

  }

  function riga(p) {
    if (tabella.matches) return rigaModificabile(p);
    const r = el('div', 'pc-riga' + (p.stornata ? ' stornata' : ''));
    r.dataset.id = p.id;
    r.tabIndex = 0;
    r.setAttribute('role', 'button');

    const commesse = el('div', 'pc-commesse mono', p.commesse || 'senza numero');
    const cliente = el('div', 'pc-cliente', p.cliente || '—');
    const software = el('div', 'pc-software');
    for (const s of p.software) software.append(el('span', 'chip', s));

    for (const l of p.lingue) software.append(el('span', 'chip lingua', l));

    const stato = selettoreStato(p);
    const hardware = el('div', 'pc-hardware', p.hardware);
    const note = el('div', 'pc-note', testoNote(p));
    r.append(maniglia(p), commesse, cliente, software, stato, hardware, note);
    r.addEventListener('click', () => apri(p.id));
    r.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === r) apri(p.id); });
    return r;
  }

  const testoNote = p => (p.stornata && !/stornat/i.test(p.note) ? ['stornata', p.note].filter(Boolean).join(' · ') : p.note);

  /** Lo stato si cambia direttamente dalla lista: è la cosa che si cambia più spesso. */
  function selettoreStato(p) {
    const stato = el('select', 'pc-stato ' + classeStato(p.stato));
    stato.setAttribute('aria-label', `Stato del PC ${p.commesse}`);
    for (const s of [...new Set([...STATI, ...usati('stato'), p.stato].filter(Boolean))]) {
      const o = el('option', null, s);
      o.value = s;
      if (s === p.stato) o.selected = true;
      stato.append(o);
    }
    if (!p.stato) { const o = el('option', null, '—'); o.value = ''; o.selected = true; stato.prepend(o); }
    stato.addEventListener('click', e => e.stopPropagation());
    stato.addEventListener('change', () => {
      p.stato = stato.value;
      p.modificato = new Date().toISOString();
      salva();
      disegna();
    });
    return stato;
  }

  // ─────────────── la riga che si modifica sul posto (PC)

  function cambia(p, valori, { ridisegna = false } = {}) {
    Object.assign(p, valori, { modificato: new Date().toISOString() });
    salva();
    if (ridisegna) disegna();
    else disegnaConti();
  }

  /**
   * Una cella di testo che si scrive direttamente: Invio conferma, Esc rimette com'era,
   * uscire dalla cella salva.
   */
  function cella(p, chiave, classe, segnaposto, pulisci = v => v) {
    const c = el('div', classe + ' modificabile', p[chiave]);
    try { c.contentEditable = 'plaintext-only'; } catch (_) { c.contentEditable = 'true'; }
    c.spellcheck = false;
    c.dataset.vuoto = segnaposto;
    c.setAttribute('role', 'textbox');
    c.setAttribute('aria-label', segnaposto);
    c.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); c.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); c.textContent = p[chiave]; c.blur(); }
    });
    c.addEventListener('blur', () => {
      const v = pulisci(testo(c.textContent).replace(/\s+/g, ' '));
      if (v !== p[chiave]) cambia(p, { [chiave]: v });
      c.textContent = p[chiave];
    });
    return c;
  }

  /**
   * Una cella con un elenco (software, lingue): un clic su un chip lo toglie, «+» apre un
   * campo con le voci già usate come suggerimenti.
   */
  function cellaElenco(p, campo, { lista, nome, vuoto = '', classe }) {
    const box = el('div', classe);
    if (!p[campo].length && vuoto) box.append(el('span', 'pc-vuoto-elenco', vuoto));
    for (const s of p[campo]) {
      const b = el('button', 'chip togli' + (campo === 'lingue' ? ' lingua' : ''), s);
      b.type = 'button';
      b.title = `Togli ${s}`;
      b.addEventListener('click', () => {
        cambia(p, { [campo]: p[campo].filter(x => x !== s) }, { ridisegna: true });
        mostraMessaggio(`Tolto ${s}.`, 'Annulla', () => cambia(p, { [campo]: [...p[campo], s] }, { ridisegna: true }));
      });
      box.append(b);
    }
    const piu = el('button', 'chip piu', '+');
    piu.type = 'button';
    piu.title = `Aggiungi ${nome}`;
    piu.setAttribute('aria-label', `Aggiungi ${nome}`);
    piu.addEventListener('click', () => {
      const i = el('input', 'pc-sw-nuovo');
      i.setAttribute('list', lista);
      i.placeholder = nome;
      let chiuso = false;   // togliere il campo lo fa uscire, e l'uscita richiamerebbe fine
      const fine = salvare => {
        if (chiuso) return;
        chiuso = true;
        const v = testo(i.value);
        i.remove();
        if (salvare && v && !p[campo].includes(v)) cambia(p, { [campo]: [...p[campo], v] }, { ridisegna: true });
        else disegna();
      };
      i.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); fine(true); }
        else if (e.key === 'Escape') { e.preventDefault(); fine(false); }
      });
      i.addEventListener('blur', () => fine(true));
      const segnaposto = box.querySelector('.pc-vuoto-elenco');
      if (segnaposto) segnaposto.remove();
      piu.replaceWith(i);
      i.focus();
    });
    box.append(piu);
    return box;
  }

  function rigaModificabile(p) {
    const r = el('div', 'pc-riga sul-posto' + (p.stornata ? ' stornata' : ''));
    r.dataset.id = p.id;
    const altro = el('button', 'pc-altro', '⋯');
    altro.type = 'button';
    altro.title = 'Tutti i campi: consegna, stornata, elimina';
    altro.setAttribute('aria-label', `Apri la scheda del PC ${p.commesse}`);
    altro.addEventListener('click', () => apri(p.id));
    const copia = el('button', 'pc-altro pc-copia');
    copia.type = 'button';
    copia.title = 'Copia la riga per Excel';
    copia.setAttribute('aria-label', `Copia per Excel il PC ${p.commesse}`);
    copia.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6.5" y="6.5" width="10" height="10" rx="2"/><path d="M13.5 4.5v-.5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 4v7A1.5 1.5 0 0 0 5 12.5h.5"/></svg>';
    copia.addEventListener('click', () => copiaPerExcel(p));
    const azioni = el('div', 'pc-azioni');
    azioni.append(copia, altro);

    r.append(
      maniglia(p),
      cella(p, 'commesse', 'pc-commesse mono', 'commessa', v => v.replace(/\s*\+\s*/g, ' + ')),
      cella(p, 'cliente', 'pc-cliente', 'cliente'),
      cellaElenco(p, 'software', { lista: 'pc-sw-usati', nome: 'software', classe: 'pc-software' }),
      selettoreStato(p),
      cellaElenco(p, 'lingue', { lista: 'pc-lingue-usate', nome: 'lingua', vuoto: 'Italiano', classe: 'pc-lingue' }),
      cella(p, 'hardware', 'pc-hardware', 'hardware'),
      cella(p, 'note', 'pc-note', 'note'),
      azioni);
    return r;
  }

  // ─────────────── copiare un PC per il foglio Excel
  //
  // La riga va negli appunti come testo separato da tabulazioni, che Excel incolla cella
  // per cella, con le colonne del foglio di prima: commessa, cliente, software, stato,
  // due colonne vuote, note, hardware, consegna («luglio 2026»). Come nel foglio, un PC
  // con più software prende una riga in più per ognuno, con solo il software. Le lingue,
  // che il foglio non aveva, finiscono nelle note.

  const cellaTsv = v => {
    const t = testo(v);
    return /[\t\n\r"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };

  /** I valori delle colonne del foglio, e i software (uno per riga). */
  function colonneExcel(p) {
    const note = [p.note];
    if (p.lingue.length) note.push(`Lingue: ${p.lingue.join(', ')}`);
    if (p.stornata && !/stornat/i.test(p.note)) note.push('COMMESSA STORNATA');
    return {
      commesse: p.commesse, cliente: p.cliente, stato: p.stato,
      note: note.filter(Boolean).join(' · '), hardware: p.hardware,
      consegna: p.consegna ? nomeMese(p.consegna).toLocaleLowerCase('it') : '',
      software: p.software.length ? p.software : ['']
    };
  }

  function righeExcel(p) {
    const c = colonneExcel(p);
    const [primo, ...altri] = c.software;
    const righe = [[c.commesse, c.cliente, primo, c.stato, '', '', c.note, c.hardware, c.consegna]];
    for (const s of altri) righe.push(['', '', s, '', '', '', '', '', '']);
    return righe.map(r => r.map(cellaTsv).join('\t')).join('\r\n');
  }

  // La stessa riga come tabella HTML, che Excel incolla con la formattazione del foglio:
  // le celle unite sulle righe del software, i bordi sottili, il testo centrato e a capo,
  // le note a sinistra, il giallo sugli stati ancora aperti, le stornate in grigio.
  const html = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const testoCella = t => html(t).replace(/\r?\n/g, '<br style="mso-data-placement:same-cell">');

  function tabellaExcel(p) {
    const c = colonneExcel(p);
    const n = c.software.length;
    const colore = p.stornata ? 'color:#A6A6A6;' : 'color:#000000;';
    const base = `border:.5pt solid windowtext;vertical-align:middle;white-space:normal;font-family:Arial,sans-serif;font-size:10pt;${colore}`;
    const td = (testo, { unite = true, allinea = 'center', sfondo = '' } = {}) =>
      `<td${unite && n > 1 ? ` rowspan="${n}"` : ''} style="${base}text-align:${allinea};${sfondo ? `background:${sfondo};` : ''}">${testoCella(testo)}</td>`;
    const giallo = classeStato(p.stato) === 'aperto' && !p.stornata ? '#FFFFCC' : '';
    const prima = [
      td(c.commesse), td(c.cliente), td(c.software[0], { unite: false }), td(c.stato, { sfondo: giallo }),
      td(''), td(''), td(c.note, { allinea: 'left' }), td(c.hardware), td(c.consegna)
    ].join('');
    const altre = c.software.slice(1).map(s => `<tr>${td(s, { unite: false })}</tr>`).join('');
    return '<html><head><meta charset="utf-8"></head><body>' +
      `<table style="border-collapse:collapse"><tr>${prima}</tr>${altre}</table></body></html>`;
  }

  async function copiaPerExcel(p) {
    const tsv = righeExcel(p);
    const tabella = tabellaExcel(p);
    try {
      // Tutte e due le forme: Excel prende la tabella, un editor di testo le tabulazioni.
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([tabella], { type: 'text/html' }),
        'text/plain': new Blob([tsv], { type: 'text/plain' })
      })]);
    } catch (_) {
      // Senza ClipboardItem o senza permesso: la tabella si disegna fuori schermo, si
      // seleziona e si copia col vecchio «copia», che porta anche la formattazione.
      const box = el('div');
      box.style.cssText = 'position:fixed;left:-10000px;top:0;';
      box.innerHTML = tabella.replace(/^.*<body>|<\/body>.*$/g, '');
      document.body.append(box);
      const r = document.createRange();
      r.selectNodeContents(box);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      const ok = document.execCommand('copy');
      sel.removeAllRanges();
      box.remove();
      if (!ok) { mostraMessaggio('Copia non riuscita: il browser non lascia scrivere negli appunti.'); return; }
    }
    mostraMessaggio(`Copiato il PC ${p.commesse || p.cliente}: in Excel clicca la cella della commessa e incolla (Ctrl+V).`);
  }

  // ─────────────── trascinare le righe
  //
  // Dalla maniglia a sinistra di ogni riga. Mentre si trascina, la riga segue il
  // puntatore e al suo posto si apre uno spazio tratteggiato dove andrà a finire;
  // il mese di arrivo si accende, e la riga dice in quale mese e in che posizione
  // finirà. Compaiono anche, tratteggiati, i mesi che ancora non hanno PC (dal mese
  // dopo il più recente fino a un anno fa), per spostarci un PC. Esc annulla.

  let trascina = null;
  const SOGLIA = 4;          // px prima che una pressione diventi un trascinamento
  const BORDO = 56;          // px dal bordo della finestra in cui la pagina scorre da sola
  const FANTASMI_MAX = 30;

  function maniglia(p) {
    const m = el('span', 'pc-maniglia');
    m.title = 'Trascina per spostare il PC, anche in un altro mese';
    m.setAttribute('aria-hidden', 'true');
    m.innerHTML = '<svg viewBox="0 0 10 16" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg>';
    m.addEventListener('pointerdown', e => premi(e, p.id));
    m.addEventListener('click', e => e.stopPropagation());   // sul telefono la riga apre la scheda
    return m;
  }

  const meseDopo = (m, n = 1) => {
    const [y, mm] = m.split('-').map(Number);
    const d = new Date(y, mm - 1 + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  /** Le sezioni tratteggiate dei mesi senza PC, al loro posto nell'elenco. */
  function aggiungiFantasmi() {
    const lista = $('pc-lista');
    const presenti = [...lista.querySelectorAll('.pc-mese')].map(s => s.dataset.mese);
    const datati = presenti.filter(Boolean).sort().reverse();
    const ora = meseAttuale();
    const alto = meseDopo(datati[0] && datati[0] > ora ? datati[0] : ora);
    const minimo = meseDopo(ora, -12);
    const basso = datati.length && datati[datati.length - 1] > minimo ? datati[datati.length - 1] : minimo;
    const nuovi = [];
    for (let m = alto; m >= basso && nuovi.length < FANTASMI_MAX; m = meseDopo(m, -1)) {
      if (presenti.includes(m)) continue;
      const sezione = el('section', 'pc-mese fantasma' + (m === ora ? ' corrente' : ''));
      sezione.dataset.mese = m;
      const h = el('h2');
      h.append(nomeMese(m), el('span', 'pc-conto', ' · 0 PC'));
      if (m === ora) h.append(el('span', 'questo-mese', 'questo mese'));
      sezione.append(h, el('div', 'pc-gruppo senza-righe'));
      const dopo = [...lista.querySelectorAll('.pc-mese')].find(s => s.dataset.mese && s.dataset.mese < m);
      lista.insertBefore(sezione, dopo || null);
      nuovi.push(sezione);
    }
    return nuovi;
  }

  /** La posizione di una riga senza lo spostamento delle animazioni. */
  const metà = r => r.getBoundingClientRect().top + r.offsetHeight / 2;

  function premi(e, id) {
    if (trascina || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    // Una cella che si stava scrivendo si salva prima di partire (e può ridisegnare la lista).
    const a = document.activeElement;
    if (a && $('pc-lista').contains(a) && a.blur) a.blur();
    trascina = { id, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pointer: e.pointerId, partito: false };
    window.addEventListener('pointermove', muovi);
    window.addEventListener('pointerup', lascia);
    window.addEventListener('pointercancel', annullaTrascina);
    window.addEventListener('keydown', tastoTrascina, true);
  }

  function parti() {
    const t = trascina;
    const lista = $('pc-lista');
    const riga = [...lista.querySelectorAll('.pc-riga')].find(r => r.dataset.id === t.id);
    if (!riga) { finisci(); return false; }
    const rett = riga.getBoundingClientRect();
    t.partito = true;
    t.riga = riga;
    t.dx = t.x0 - rett.left;
    t.dy = t.y0 - rett.top;
    t.altezza = rett.height;
    t.daMese = riga.closest('.pc-mese').dataset.mese;

    // La riga che vola: una copia, con gli stati scelti (la copia di un select non li tiene).
    const v = riga.cloneNode(true);
    const scelte = riga.querySelectorAll('select');
    v.querySelectorAll('select').forEach((s, i) => { s.value = scelte[i].value; });
    v.classList.add('pc-volante');
    v.removeAttribute('tabindex');
    v.style.width = rett.width + 'px';
    v.style.left = rett.left + 'px';
    v.style.top = rett.top + 'px';
    t.etichetta = el('span', 'pc-volante-dove');
    v.append(t.etichetta);
    document.body.append(v);
    t.volante = v;

    document.body.classList.add('pc-trascinando');
    // Senza l'«ancoraggio» del browser, che quando lo spazio si apre sopra fa scorrere la
    // pagina per tenere ferma la riga sotto: la lista scapperebbe dal puntatore.
    document.documentElement.style.overflowAnchor = 'none';

    // Al suo posto lo spazio dove andrà a finire; la riga vera si nasconde.
    t.spazio = nuovoSpazio(t.altezza, false);
    riga.before(t.spazio);
    riga.classList.add('trascinata');
    t.fantasmi = aggiungiFantasmi();
    // I mesi aggiunti sopra spingono giù la lista: si scorre perché lo spazio resti
    // esattamente dove era la riga, sotto il puntatore. In fondo si aggiunge lo spazio
    // che serve perché la pagina possa scorrere anche quando è corta.
    const spinta = t.spazio.getBoundingClientRect().top - rett.top;
    t.riserva = el('div', 'pc-riserva');
    const manca = window.scrollY + spinta + window.innerHeight - document.body.offsetHeight;
    // Più un margine: mentre uno spazio si chiude e l'altro si apre la pagina è un po' più
    // corta, e il browser non deve riportarla su.
    t.riserva.style.height = Math.max(0, Math.ceil(manca)) + t.altezza * 3 + 'px';
    $('pc-lista').after(t.riserva);
    window.scrollBy(0, spinta);
    segnaGruppi();
    t.giro = requestAnimationFrame(scorri);
    return true;
  }

  function nuovoSpazio(altezza, cresce) {
    const s = el('div', 'pc-spazio');
    s.append(el('div', 'pc-spazio-dentro'));
    s.style.height = (cresce ? 0 : altezza) + 'px';
    if (cresce) {
      s.getBoundingClientRect();
      requestAnimationFrame(() => { if (s.isConnected && !s.classList.contains('uscente')) s.style.height = altezza + 'px'; });
    }
    return s;
  }

  /** Lo spazio si sposta: quello vecchio si chiude, quello nuovo si apre, tutto scorre. */
  function spostaSpazio(gruppo, prima) {
    const t = trascina;
    const vecchio = t.spazio;
    vecchio.style.height = vecchio.getBoundingClientRect().height + 'px';
    vecchio.classList.add('uscente');
    vecchio.getBoundingClientRect();
    vecchio.style.height = '0px';
    setTimeout(() => vecchio.remove(), 220);
    t.spazio = nuovoSpazio(t.altezza, true);
    gruppo.insertBefore(t.spazio, prima);
    segnaGruppi();
  }

  const righeDi = g => [...g.querySelectorAll(':scope > .pc-riga:not(.trascinata)')];

  /** Il gruppo di arrivo acceso, i conti dei mesi aggiornati, i gruppi rimasti vuoti col suggerimento. */
  function segnaGruppi() {
    const t = trascina;
    const arrivo = t.spazio.closest('.pc-mese');
    for (const s of $('pc-lista').querySelectorAll('.pc-mese')) {
      const g = s.querySelector('.pc-gruppo');
      const n = righeDi(g).length + (s === arrivo ? 1 : 0);
      s.classList.toggle('destinazione', s === arrivo);
      g.classList.toggle('senza-righe', n === 0);
      const conto = s.querySelector('.pc-conto');
      if (conto) conto.textContent = ` · ${n} PC`;
    }
    const fila = [...arrivo.querySelector('.pc-gruppo').children]
      .filter(c => c === t.spazio || c.matches('.pc-riga:not(.trascinata)'));
    const i = fila.indexOf(t.spazio) + 1, n = fila.length;
    const mese = arrivo.dataset.mese;
    t.etichetta.textContent = mese !== t.daMese
      ? `→ ${mese ? nomeMese(mese) : 'senza data'} · ${i}° di ${n}`
      : `${i}° di ${n}`;
    t.volante.classList.toggle('altro-mese', mese !== t.daMese);
  }

  /**
   * Dove cade la riga che vola (il suo centro, ovunque la si sia presa): il mese della
   * sezione sotto, e prima di quale riga.
   */
  function cerca(y) {
    const sezioni = [...$('pc-lista').querySelectorAll('.pc-mese')];
    let sezione = sezioni[0];
    for (const s of sezioni) if (s.getBoundingClientRect().top <= y) sezione = s;
    const gruppo = sezione.querySelector('.pc-gruppo');
    const prima = righeDi(gruppo).find(r => metà(r) > y) || null;
    return { gruppo, prima };
  }

  function aggiorna() {
    const t = trascina;
    t.volante.style.top = (t.y - t.dy) + 'px';
    const { gruppo, prima } = cerca(t.y - t.dy + t.altezza / 2);
    // Lo spazio è già lì? (fra lo spazio e la riga ci può essere la riga nascosta)
    let dopo = t.spazio.nextElementSibling;
    while (dopo && !dopo.matches('.pc-riga:not(.trascinata)')) dopo = dopo.nextElementSibling;
    if (t.spazio.parentNode === gruppo && dopo === prima) return;
    spostaSpazio(gruppo, prima);
  }

  function muovi(e) {
    const t = trascina;
    if (!t || e.pointerId !== t.pointer || t.atterra) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (!t.partito) {
      if (Math.hypot(t.x - t.x0, t.y - t.y0) < SOGLIA || !parti()) return;
    }
    e.preventDefault();
    aggiorna();
  }

  /** Vicino al bordo della finestra la pagina scorre da sola, più veloce più si è vicini. */
  function scorri() {
    const t = trascina;
    if (!t || !t.partito || t.atterra) return;
    const alto = document.querySelector('header').getBoundingClientRect().bottom;
    let v = 0;
    if (t.y < alto + BORDO) v = -Math.min(1, (alto + BORDO - t.y) / BORDO);
    else if (t.y > window.innerHeight - BORDO) v = Math.min(1, (t.y - window.innerHeight + BORDO) / BORDO);
    if (v) {
      const prima = window.scrollY;
      window.scrollBy(0, Math.round(v * 18));
      if (window.scrollY !== prima) aggiorna();
    }
    t.giro = requestAnimationFrame(scorri);
  }

  function tastoTrascina(e) {
    if (e.key === 'Escape' && trascina) { e.preventDefault(); e.stopPropagation(); annullaTrascina(); }
  }

  function lascia(e) {
    const t = trascina;
    if (!t || e.pointerId !== t.pointer) return;
    if (!t.partito) { finisci(); return; }
    t.atterra = true;
    const arrivo = t.spazio.closest('.pc-mese');
    let dopo = t.spazio.nextElementSibling;
    while (dopo && !dopo.matches('.pc-riga:not(.trascinata)')) dopo = dopo.nextElementSibling;
    let primaDi = t.spazio.previousElementSibling;
    while (primaDi && !primaDi.matches('.pc-riga:not(.trascinata)')) primaDi = primaDi.previousElementSibling;
    const dove = { mese: arrivo.dataset.mese, prima: dopo && dopo.dataset.id, dopo: primaDi && primaDi.dataset.id };
    // La riga plana nello spazio, poi si mette davvero al suo posto.
    const r = t.spazio.getBoundingClientRect();
    t.volante.classList.add('atterra');
    t.volante.style.left = r.left + 'px';
    t.volante.style.top = r.top + 'px';
    setTimeout(() => {
      const sopra = t.spazio.getBoundingClientRect().top;
      finisci();
      const cambiato = sposta(t.id, dove);
      disegna();
      const riga = [...$('pc-lista').querySelectorAll('.pc-riga')].find(x => x.dataset.id === t.id);
      if (!riga) return;
      window.scrollBy(0, riga.getBoundingClientRect().top - sopra);
      if (cambiato) {
        riga.classList.add('appena-spostata');
        effetti.gioca('incolla', riga.getBoundingClientRect());
      }
    }, 160);
  }

  function annullaTrascina() {
    const t = trascina;
    if (!t || t.atterra) return;
    if (!t.partito) { finisci(); return; }
    // Si torna com'era, con la riga dove si trova lo spazio adesso: la lista non salta.
    const spazio = t.spazio.getBoundingClientRect().top;
    finisci();
    disegna();
    const riga = [...$('pc-lista').querySelectorAll('.pc-riga')].find(x => x.dataset.id === t.id);
    if (riga) window.scrollBy(0, riga.getBoundingClientRect().top - spazio);
  }

  /** Si toglie tutto quello che il trascinamento aveva aggiunto. */
  function finisci() {
    const t = trascina;
    trascina = null;
    window.removeEventListener('pointermove', muovi);
    window.removeEventListener('pointerup', lascia);
    window.removeEventListener('pointercancel', annullaTrascina);
    window.removeEventListener('keydown', tastoTrascina, true);
    if (!t || !t.partito) return;
    cancelAnimationFrame(t.giro);
    t.volante.remove();
    for (const s of $('pc-lista').querySelectorAll('.pc-spazio')) s.remove();
    for (const f of t.fantasmi) f.remove();
    t.riserva.remove();
    t.riga.classList.remove('trascinata');
    document.body.classList.remove('pc-trascinando');
    document.documentElement.style.overflowAnchor = '';
  }

  /**
   * Il PC va nel mese, prima o dopo un altro PC. Il mese di arrivo si rinumera tutto
   * (anche i PC nascosti dalla ricerca o dal filtro, che restano dov'erano rispetto
   * agli altri); cambia «modificato» solo chi cambia davvero. Restituisce se è cambiato qualcosa.
   */
  function sposta(id, { mese, prima, dopo }) {
    const p = dati.pc.find(x => x.id === id);
    if (!p) return false;
    const gruppo = dati.pc.filter(x => x.consegna === mese && x !== p).sort(perPosizione);
    let i = gruppo.length;
    if (prima) i = gruppo.findIndex(x => x.id === prima);
    else if (dopo) i = gruppo.findIndex(x => x.id === dopo) + 1;
    if (i < 0) i = gruppo.length;
    gruppo.splice(i, 0, p);
    const adesso = new Date().toISOString();
    const vecchi = [];
    gruppo.forEach((x, k) => {
      if (x.ordine === k + 1 && x.consegna === mese) return;
      vecchi.push({ x, ordine: x.ordine, consegna: x.consegna });
      Object.assign(x, { ordine: k + 1, consegna: mese, modificato: adesso });
    });
    // Già al suo posto, e i numeri c'erano già: niente da salvare.
    if (!vecchi.length) return false;
    salva();
    const suo = vecchi.find(v => v.x === p);
    if (!suo) return false;
    const nome = p.commesse || p.cliente || 'senza numero';
    const dove = mese ? nomeMese(mese).toLocaleLowerCase('it') : 'senza data di consegna';
    mostraMessaggio(suo.consegna !== mese ? `PC ${nome} spostato in ${dove}.` : `PC ${nome}: ${i + 1}° di ${gruppo.length} in ${dove}.`,
      'Annulla', () => {
        // Si torna a prima, ma più recenti dello spostamento, così vale anche su OneDrive.
        const ora = new Date().toISOString();
        for (const v of vecchi) Object.assign(v.x, { ordine: v.ordine, consegna: v.consegna, modificato: ora });
        salva();
        disegna();
      });
    return true;
  }

  // ─────────────── la scheda di un PC

  let aperto = null;
  // Nella scheda software e lingue sono chip da accendere e spegnere.
  const scelti = { software: [], lingue: [] };
  const BASE = { software: SOFTWARE, lingue: LINGUE };
  const BOX = { software: 'pcf-software', lingue: 'pcf-lingue' };

  function disegnaScelti(campo) {
    const box = $(BOX[campo]);
    box.replaceChildren();
    for (const s of [...new Set([...BASE[campo], ...usati(campo), ...scelti[campo]])]) {
      const acceso = scelti[campo].includes(s);
      const b = el('button', 'chip' + (acceso ? ' acceso' : ''), s);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(acceso));
      b.addEventListener('click', () => {
        scelti[campo] = acceso ? scelti[campo].filter(x => x !== s) : [...scelti[campo], s];
        disegnaScelti(campo);
      });
      box.append(b);
    }
  }
  const disegnaSoftware = () => disegnaScelti('software');

  function apri(id) {
    const p = id ? dati.pc.find(x => x.id === id) : null;
    aperto = p ? p.id : null;
    $('pcf-titolo').textContent = p ? 'Modifica PC' : 'Nuovo PC';
    $('pcf-commesse').value = p ? p.commesse : '';
    $('pcf-cliente').value = p ? p.cliente : '';
    $('pcf-hardware').value = p ? p.hardware : '';
    scelti.lingue = p ? [...p.lingue] : [];
    disegnaScelti('lingue');
    $('pcf-altra-lingua').value = '';
    $('pcf-consegna').value = p ? p.consegna : '';
    $('pcf-note').value = p ? p.note : '';
    $('pcf-stornata').checked = p ? p.stornata : false;
    scelti.software = p ? [...p.software] : [];
    disegnaSoftware();
    $('pcf-altro').value = '';

    const stato = $('pcf-stato');
    stato.replaceChildren();
    for (const s of [...new Set([...STATI, ...usati('stato'), p && p.stato].filter(Boolean))]) {
      const o = el('option', null, s);
      o.value = s;
      stato.append(o);
    }
    stato.value = p && p.stato ? p.stato : STATI[0];

    const dl = $('pcf-hardware-usati');
    dl.replaceChildren(...usati('hardware').map(h => { const o = el('option'); o.value = h; return o; }));
    const dc = $('pcf-clienti-usati');
    dc.replaceChildren(...usati('cliente').map(h => { const o = el('option'); o.value = h; return o; }));

    $('pcf-elimina').hidden = !p;
    $('pcf-copia').hidden = !p;
    $('pcf-errore').textContent = '';
    $('scheda-pc').showModal();
    if (!p) $('pcf-commesse').focus();
  }

  function chiudi() { $('scheda-pc').close(); aperto = null; }

  function copiaDallaScheda() {
    const p = aperto && dati.pc.find(x => x.id === aperto);
    if (p) copiaPerExcel(p);
  }

  function aggiungiAltraLingua() {
    const t = testo($('pcf-altra-lingua').value);
    if (t && !scelti.lingue.includes(t)) scelti.lingue.push(t);
    $('pcf-altra-lingua').value = '';
    disegnaScelti('lingue');
  }

  function aggiungiAltro() {
    const t = testo($('pcf-altro').value);
    if (t && !scelti.software.includes(t)) scelti.software.push(t);
    $('pcf-altro').value = '';
    disegnaSoftware();
  }

  function salvaScheda(e) {
    e.preventDefault();
    if (testo($('pcf-altro').value)) aggiungiAltro();
    if (testo($('pcf-altra-lingua').value)) aggiungiAltraLingua();
    const valori = {
      commesse: testo($('pcf-commesse').value).replace(/\s*\+\s*/g, ' + '),
      cliente: testo($('pcf-cliente').value),
      software: [...scelti.software],
      stato: $('pcf-stato').value,
      hardware: testo($('pcf-hardware').value),
      lingue: [...scelti.lingue],
      consegna: $('pcf-consegna').value,
      note: testo($('pcf-note').value),
      stornata: $('pcf-stornata').checked
    };
    if (!valori.commesse && !valori.cliente) {
      $('pcf-errore').textContent = 'Serve almeno il numero di commessa o il cliente.';
      $('pcf-commesse').focus();
      return;
    }
    const adesso = new Date().toISOString();
    const esistente = aperto && dati.pc.find(p => p.id === aperto);
    // Cambiando mese dalla scheda il PC va in cima al mese nuovo.
    if (esistente && esistente.consegna !== valori.consegna) valori.ordine = undefined;
    if (esistente) Object.assign(esistente, valori, { modificato: adesso });
    else dati.pc.push(normalizza({ id: nuovoId(), ...valori, creato: adesso, modificato: adesso }));
    salva();
    chiudi();
    disegna();
    mostraMessaggio(esistente ? 'Modifiche salvate.' : 'PC aggiunto.');
  }

  function elimina() {
    const i = dati.pc.findIndex(p => p.id === aperto);
    if (i < 0) return;
    const [tolto] = dati.pc.splice(i, 1);
    dati.eliminati.push({ id: tolto.id, quando: new Date().toISOString() });
    salva();
    chiudi();
    disegna();
    mostraMessaggio(`Eliminato il PC ${tolto.commesse || tolto.cliente}.`, 'Annulla', () => {
      dati.eliminati = dati.eliminati.filter(t => t.id !== tolto.id);
      dati.pc.push({ ...tolto, modificato: new Date().toISOString() });
      salva();
      disegna();
    });
  }

  // ─────────────── importa da Excel
  //
  // Si copiano le righe dal foglio e si incollano: Excel le mette negli appunti
  // separate da tabulazioni, con le celle su più righe fra virgolette. Le colonne sono
  // quelle del foglio: commessa, cliente, software, stato, due colonne che qui non
  // servono, note, hardware, consegna. Una riga con solo il software continua il PC
  // di sopra (un PC con più software); le righe vuote separano i mesi e si saltano.

  function righeTsv(t) {
    const righe = [];
    let riga = [], cella = '', virgolette = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (virgolette) {
        if (c === '"' && t[i + 1] === '"') { cella += '"'; i++; }
        else if (c === '"') virgolette = false;
        else cella += c;
      } else if (c === '"' && cella === '') virgolette = true;
      else if (c === '\t') { riga.push(cella); cella = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && t[i + 1] === '\n') i++;
        riga.push(cella); righe.push(riga); riga = []; cella = '';
      } else cella += c;
    }
    if (cella || riga.length) { riga.push(cella); righe.push(riga); }
    return righe;
  }

  function leggiIncollato(t) {
    const pc = [];
    for (const r of righeTsv(t)) {
      const c = i => testo(r[i]).replace(/\s+/g, ' ');
      if (r.every(x => !testo(x))) continue;
      if (/^commess/i.test(c(0))) continue;   // la riga dei titoli
      if (!c(0) && !c(1) && pc.length) {
        // Continua il PC di sopra: altro software, o altre parti del testo.
        const p = pc[pc.length - 1];
        if (c(2)) p.software.push(c(2));
        if (c(6)) p.note = [p.note, c(6)].filter(Boolean).join(' ');
        if (c(7)) p.hardware = [p.hardware, c(7)].filter(Boolean).join(' ');
        continue;
      }
      const note = c(6);
      const consegna = leggiMese(c(8));
      pc.push({
        commesse: c(0).replace(/\s*\+\s*/g, ' + '),
        cliente: c(1),
        software: c(2) ? c(2).split(/\s*[,;/]\s*|\n/).filter(Boolean) : [],
        stato: c(3),
        note: [note, !consegna && c(8) ? `consegna: ${c(8)}` : ''].filter(Boolean).join(' · '),
        hardware: c(7),
        consegna,
        // Nel foglio la commessa stornata era solo grigia: qui lo dice la nota.
        stornata: /stornat/i.test(note)
      });
    }
    return pc;
  }

  const chiaveCommesse = t => chiaro(t).replace(/\s+/g, '');

  function anteprimaImporta() {
    const letti = leggiIncollato($('pci-testo').value);
    const nuovi = letti.filter(p => !dati.pc.some(x => chiaveCommesse(x.commesse) === chiaveCommesse(p.commesse) && p.commesse));
    $('pci-esito').textContent = letti.length
      ? `${letti.length} PC letti: ${nuovi.length} nuovi, ${letti.length - nuovi.length} già presenti (verranno aggiornati).`
      : 'Incolla qui le righe copiate dal foglio Excel.';
    $('pci-importa').disabled = !letti.length;
    return letti;
  }

  function importa() {
    const letti = anteprimaImporta();
    if (!letti.length) return;
    const prima = JSON.parse(JSON.stringify(dati));
    const adesso = new Date().toISOString();
    let nuovi = 0, aggiornati = 0;
    for (const l of letti) {
      const c = l.commesse && dati.pc.find(x => chiaveCommesse(x.commesse) === chiaveCommesse(l.commesse));
      if (c) { Object.assign(c, normalizza({ ...c, ...l, id: c.id, creato: c.creato, modificato: adesso })); aggiornati++; }
      else { dati.pc.push(normalizza({ ...l, id: nuovoId(), creato: adesso, modificato: adesso })); nuovi++; }
    }
    salva();
    $('importa-pc').close();
    $('pci-testo').value = '';
    disegna();
    mostraMessaggio(`Importati ${nuovi} PC nuovi, ${aggiornati} aggiornati.`, 'Annulla', () => {
      // Si torna a prima, ma più recenti dell'importazione, così vale anche su OneDrive.
      const ora = new Date().toISOString();
      const tenuti = new Set(prima.pc.map(p => p.id));
      dati = {
        versione: 1,
        pc: prima.pc.map(p => ({ ...p, modificato: ora })),
        eliminati: [...prima.eliminati, ...dati.pc.filter(p => !tenuti.has(p.id)).map(p => ({ id: p.id, quando: ora }))]
      };
      salva();
      disegna();
    });
  }

  // ─────────────── avvio

  function avvia() {
    $('pc-aggiungi').addEventListener('click', () => apri(null));
    $('pc-cerca').addEventListener('input', disegna);
    $('pc-nascondi').addEventListener('change', e => {
      nascondiFatti = e.target.checked;
      try { localStorage.setItem(CHIAVE_FILTRO, nascondiFatti ? '1' : '0'); } catch (_) {}
      disegna();
    });
    $('modulo-pc').addEventListener('submit', salvaScheda);
    $('pcf-annulla').addEventListener('click', chiudi);
    $('pcf-elimina').addEventListener('click', elimina);
    $('pcf-copia').addEventListener('click', copiaDallaScheda);
    $('pcf-aggiungi-sw').addEventListener('click', aggiungiAltro);
    $('pcf-altro').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); aggiungiAltro(); } });
    $('pcf-aggiungi-lingua').addEventListener('click', aggiungiAltraLingua);
    $('pcf-altra-lingua').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); aggiungiAltraLingua(); } });
    $('scheda-pc').addEventListener('click', e => { if (e.target === $('scheda-pc')) chiudi(); });

    $('pc-importa-apri').addEventListener('click', () => { anteprimaImporta(); $('importa-pc').showModal(); $('pci-testo').focus(); });
    $('pci-testo').addEventListener('input', anteprimaImporta);
    $('pci-importa').addEventListener('click', importa);
    $('pci-annulla').addEventListener('click', () => $('importa-pc').close());

    window.addEventListener('storage', e => { if (e.key === CHIAVE) { dati = carica(); disegna(); } });
    $('pc-lista').addEventListener('focusout', e => {
      if (ridisegnaDopo && !$('pc-lista').contains(e.relatedTarget)) {
        ridisegnaDopo = false;
        setTimeout(disegna, 0);
      }
    });
    tabella.addEventListener('change', disegna);
    onedrive.registra(sincronizza);
    disegna();
  }

  // ─────────────── all'apertura, il mese attuale al centro

  const meseAttuale = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  let daCentrare = false;

  /** Il gruppo del mese attuale, o se non c'è il più vicino (l'elenco va all'indietro). */
  function centraMeseAttuale() {
    const sezioni = [...document.querySelectorAll('#pc-lista .pc-mese')];
    if (!sezioni.length) return false;
    const m = meseAttuale();
    const datate = sezioni.filter(x => x.dataset.mese);
    const bersaglio = datate.find(x => x.dataset.mese === m) ||
      datate.find(x => x.dataset.mese < m) || datate[datate.length - 1] || sezioni[0];
    bersaglio.scrollIntoView({ block: 'center' });
    return true;
  }

  /** Aprendo la scheda: si disegna e si porta il mese attuale al centro. */
  function mostra() {
    daCentrare = true;
    disegna();
  }

  return { avvia, disegna, mostra, leggiIncollato, leggiMese };
})();

pcCommesse.avvia();
