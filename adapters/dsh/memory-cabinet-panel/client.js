(() => {
  const factory = (require) => {
    const React = require('react');
    const h = React.createElement;

    const C = {
      bg: 'var(--dsw-alias-bg-layer-1,#0b0d11)',
      panel: 'var(--dsw-alias-bg-layer-2,#121620)',
      panel2: 'var(--dsw-alias-bg-layer-2,#0f131b)',
      fg: 'var(--dsw-alias-label-primary,#e8eaf0)',
      dim: 'var(--dsw-alias-label-secondary,#8f96a3)',
      line: 'var(--dsw-alias-border-l2,#222838)',
      acc: '#67a8ff',
      ok: '#3ddc84',
      warn: '#fbbf24',
    };
    const css = {
      page: { height: '100%', boxSizing: 'border-box', overflowY: 'auto', padding: '20px 26px 60px', background: C.bg, color: C.fg, fontFamily: 'inherit' },
      panel: { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, marginTop: 14 },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10 },
      stat: { background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 11, padding: '12px 14px' },
      muted: { color: C.dim, fontSize: 12.5, lineHeight: 1.7 },
      pre: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'ui-monospace,Consolas,monospace', fontSize: 12.5, lineHeight: 1.65, color: '#c9cdd6', margin: 0 },
      tab: (on) => ({ padding: '8px 2px', cursor: 'pointer', fontSize: 13.5, color: on ? C.fg : C.dim, border: 'none', background: 'none', font: 'inherit', borderBottom: `2px solid ${on ? C.acc : 'transparent'}` }),
      btn: { border: `1px solid ${C.line}`, borderRadius: 9, padding: '6px 11px', background: C.panel2, color: 'inherit', cursor: 'pointer', font: 'inherit', fontSize: 13 },
      table: { width: '100%', borderCollapse: 'collapse', fontSize: 12.5 },
      th: { textAlign: 'left', padding: '7px 8px', color: C.dim, fontWeight: 500, borderBottom: `1px solid ${C.line}` },
      td: { padding: '7px 8px', borderBottom: `1px solid ${C.line}`, verticalAlign: 'top' },
      card: { background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 10, padding: '12px 14px', marginBottom: 10 },
    };

    const Stat = ({ label, value, sub }) =>
      h('div', { style: css.stat },
        h('div', { style: css.muted }, label),
        h('div', { style: { fontSize: 22, fontWeight: 650, margin: '3px 0 1px' } }, value),
        h('div', { style: { color: C.dim, fontSize: 11.5 } }, sub ?? ''));

    function Panel({ ctx }) {
      const [tab, setTab] = React.useState('hot');
      const [data, setData] = React.useState(null);
      const [err, setErr] = React.useState('');
      const [busy, setBusy] = React.useState(false);

      const call = async (endpoint, payload = {}) => {
        const c = ctx.get('connection');
        if (!c?.rpc?.call) throw new Error('本地连接尚未就绪');
        const r = await c.rpc.call('/memory-cabinet-panel', endpoint, payload, undefined);
        if (!r?.ok) throw new Error(r?.error?.message || '读取未完成');
        return r.value;
      };

      const load = async () => {
        setBusy(true);
        setErr('');
        try {
          setData(await call('overview'));
        } catch (e) {
          setErr(String(e.message ?? e));
        } finally {
          setBusy(false);
        }
      };

      React.useEffect(() => {
        load();
      }, []);

      let body;
      if (busy && !data) body = h('p', { style: css.muted }, '读取中…');
      else if (!data) body = null;
      else if (tab === 'hot')
        body = h('div', { style: css.panel },
          data.hot.text ? h('pre', { style: css.pre }, data.hot.text) : h('p', { style: css.muted }, '便签还是空的。'));
      else if (tab === 'now')
        body = h('div', null,
          data.now?.items?.length
            ? data.now.items.map((n) =>
                h('div', { key: n.id, style: css.card },
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
                    h('span', { style: { color: C.acc, fontSize: 12, fontFamily: 'ui-monospace,Consolas,monospace' } }, n.id),
                    h('span', { style: { fontSize: 12, color: n.expired ? C.warn : C.ok } }, n.expired ? `已到期 (${n.reviewBy})` : (n.reviewBy ? `复核日 ${n.reviewBy}` : '进行中'))),
                  h('pre', { style: { ...css.pre, marginTop: 8 } }, n.body)))
            : h('p', { style: css.muted }, '近况板是空的。'));
      else if (tab === 'cards')
        body = h('div', null,
          data.cards.length
            ? data.cards.map((c) =>
                h('div', { key: c.id, style: css.card },
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
                    h('span', { style: { color: C.acc, fontSize: 12, fontFamily: 'ui-monospace,Consolas,monospace' } }, c.id),
                    h('span', { style: { fontWeight: 600, fontSize: 13.5 } }, c.title)),
                  c.body ? h('pre', { style: { ...css.pre, marginTop: 8 } }, c.body) : null))
            : h('p', { style: css.muted }, '还没有事件卡。'));
      else if (tab === 'pending')
        body = h('div', { style: css.panel },
          data.pending.length
            ? h('table', { style: css.table },
                h('thead', null, h('tr', null, ['编号', '日期', '观察到什么', '状态'].map((t) => h('th', { key: t, style: css.th }, t)))),
                h('tbody', null, data.pending.map((r) =>
                  h('tr', { key: r.id },
                    h('td', { style: { ...css.td, color: C.acc } }, r.id),
                    h('td', { style: css.td }, r.date),
                    h('td', { style: css.td }, r.text),
                    h('td', { style: css.td }, r.status || '待确认')))))
            : h('p', { style: css.muted }, '候选区是空的。'));
      else
        body = h('div', { style: css.panel },
          data.log.length
            ? h('table', { style: css.table },
                h('thead', null, h('tr', null, ['时间', '事件', '字节'].map((t) => h('th', { key: t, style: css.th }, t)))),
                h('tbody', null, data.log.map((r, i) =>
                  h('tr', { key: i },
                    h('td', { style: css.td }, String(r.ts).replace('T', ' ').slice(0, 19)),
                    h('td', { style: css.td }, r.event),
                    h('td', { style: css.td }, r.bytes == null ? '' : String(r.bytes))))))
            : h('p', { style: css.muted }, '没有注入记录。'));

      return h('div', { style: css.page },
        h('header', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('span', { style: { color: C.dim, fontSize: 13 } }, '‹ 工作台'),
          h('h2', { style: { margin: 0, fontSize: 16 } }, '记忆柜'),
          h('span', { style: { ...css.muted, border: `1px solid ${C.line}`, borderRadius: 999, padding: '2px 9px' } }, '只读'),
          h('span', { style: { marginLeft: 'auto', color: data ? C.ok : C.dim, fontSize: 12.5 } }, data ? '● 已连接' : '○ 未连接'),
          h('button', { style: css.btn, onClick: load, disabled: busy }, '刷新'),
          h('button', { style: css.btn, onClick: () => ctx.get('layout').selectPanel(null) }, '返回会话')),

        data
          ? h('div', { style: { ...css.grid, marginTop: 16 } },
              Stat({ label: '便签', value: data.hot.entries + ' 条', sub: `${data.hot.bytes} 字节 · HOT.md` }),
              Stat({ label: '近况', value: data.now?.active ?? 0, sub: data.now?.expired ? `${data.now.expired} 条到期` : 'NOW.md' }),
              Stat({ label: '事件卡', value: data.cards.length, sub: 'EVENTS.md' }),
              Stat({ label: '待裁决', value: data.pending.length, sub: 'CANDIDATES.md' }))
          : null,

        data ? h('div', { style: { marginTop: 14, color: C.dim, fontSize: 12 } }, `工作区：${data.root}`) : null,
        err ? h('p', { style: { color: '#ef9a9a' } }, err) : null,

        h('nav', { style: { display: 'flex', gap: 18, marginTop: 12, borderBottom: `1px solid ${C.line}`, overflowX: 'auto' } },
          [['hot', '便签'], ['now', '近况'], ['cards', '事件卡'], ['pending', '候选'], ['log', '注入记录']].map(([k, label]) =>
            h('button', { key: k, style: css.tab(tab === k), onClick: () => setTab(k) }, label))),

        h('div', { style: { marginTop: 14 } }, body));
    }

    function Icon({ size = 16 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true },
        h('rect', { x: 4, y: 3, width: 16, height: 18, rx: 2 }),
        h('path', { d: 'M4 9h16M4 15h16M9.5 12h5' }));
    }

    return {
      inject: ['slots', 'connection', 'layout'],
      apply(ctx) {
        ctx.slots.inject('main', () =>
          ctx.slots.inject('sidebar.panellist', () => {
            const stopMain = ctx.slots.register({ name: 'main', key: 'memory-cabinet-panel', inject: () => ({ ctx }) }, Panel);
            const stopIcon = ctx.slots.register({ name: 'sidebar.panellist', id: 'memory-cabinet-panel', order: 31, label: () => '记忆柜' }, Icon);
            return () => {
              stopIcon();
              stopMain();
            };
          }));
      },
    };
  };

  window.__ModuleLoader__.load({ id: 'memory-cabinet-panel', factory });
})();
