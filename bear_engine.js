/* 点点熊问答引擎：浏览器 window.BearEngine / node require 共用 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BearEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KB = null, DICT = null, MAXLEN = 10, SYN = {}, FAQ = [], CH = [], DOCS = [], SITE = [];
  var STOP_WORDS = ['请问', '请教', '怎么样', '怎么办', '怎么', '如何', '怎样', '咋样', '咋', '为什么', '为啥', '什么', '啥', '哪里', '哪儿', '在哪', '哪个', '能不能', '可不可以', '可以', '能否', '是否', '有没有', '我想', '我要', '想要', '需要', '一下', '这个', '那个', '一个', '这样', '那样', '的话', '时候', '现在', '老是', '总是', '还是', '就是', '但是', '然后', '所以', '因为', '如果', '不了', '不能', '没有', '不行', '出来', '起来', '一直', '已经', '应该', '知道', '告诉', '帮我', '帮忙', '麻烦', '谢谢', '你好', '点点熊', '小熊', '熊熊', '自己', '别的', '某个', '某些', '一些', '这些', '那些', '我们', '大家', '东西', '的时候', '一般', '具体', '到底', '究竟'];
  var STOP_CH = '的了吗呢啊呀吧嘛哦么着过和与或及把被让给我你他她它们是在有能会就都也还又该去来用做弄搞要想个这那些很太更最再才只并而且即如若则其之所以为对从向往到于上下里中内外前后时候请问哈呗啦咯喔哇嗯诶唉';
  var NEG_HINT = /为什么|为啥|不生效|没反应|不显示|不出来|报错|失败|不了|不行|没用|错误|异常|卡住|消失/;

  function nz(s) {
    return String(s || '').toLowerCase()
      .replace(/[\uff01-\uff5e]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); })
      .replace(/\s+/g, ' ').replace(/模板/g, '模版').replace(/帐号/g, '账号');
  }
  function count(hay, t) {
    if (!t) return 0; var n = 0, i = hay.indexOf(t);
    while (i >= 0) { n++; i = hay.indexOf(t, i + t.length); }
    return n;
  }

  function init(kb) {
    KB = kb; FAQ = kb.faq || []; CH = kb.chunks || []; DOCS = kb.docs || []; SITE = kb.site || []; TOPICS = null;
    SYN = {};
    Object.keys(kb.syn || {}).forEach(function (k) { SYN[nz(k)] = kb.syn[k].map(nz); });
    DICT = new Set();
    (kb.dict || []).forEach(function (t) { t = nz(t); if (t.length >= 2 && t.length <= MAXLEN) DICT.add(t); });
    Object.keys(SYN).forEach(function (k) { if (k.length >= 2) DICT.add(k); SYN[k].forEach(function (v) { if (v.length >= 2 && v.length <= MAXLEN) DICT.add(v); }); });
    STOP_WORDS.forEach(function (w) { DICT.delete(w); });
    // 预处理检索字段
    FAQ.forEach(function (f) { f._q = nz(f.q); f._k = nz((f.k || []).concat(f.al || []).join(' / ')); f._a = nz(f.a); });
    CH.forEach(function (c) { var d = DOCS[c.d] || {}; c._t = nz(d.t + ' ' + (d.t2 || '')); c._p = nz(c.p); c._x = nz(c.t.replace(/〔截图：[^〕]*〕/g, ' ')); c._i = nz((c.t.match(/〔截图：[^〕]*〕/g) || []).join(' ')); });
    SITE.forEach(function (s) { s._t = nz(s.t + ' ' + (s.n || '')); });
    DOCS.forEach(function (D, i) {
      D._t = nz(D.t + ' ' + (D.t2 || '')); D._s = nz(D.s || ''); D._o = nz(D.o || '');
      var k = -1; for (var j = 0; j < SITE.length; j++) if (SITE[j].t === D.t) { k = j; break; }
      D._ord = k >= 0 ? k : 500 + i;
    });
    var L = function (arr, k) { var s = 0; arr.forEach(function (x) { s += x[k].length; }); return s / Math.max(1, arr.length); };
    AVG = { q: L(FAQ, '_q'), k: L(FAQ, '_k'), a: L(FAQ, '_a'), t: L(CH, '_t'), p: L(CH, '_p'), x: L(CH, '_x'), i: L(CH, '_i') || 1, dt: L(DOCS, '_t'), ds: L(DOCS, '_s') || 1, do: L(DOCS, '_o') || 1 };
  }
  var AVG = {};

  // 把问题拆成检索单元：词典词（含同义词扩展）+ 剩余部分的二字组/单字
  function units(q) {
    var s = nz(q).replace(/([\u4e00-\u9fa5])[-－—~～]+(?=[\u4e00-\u9fa5])/g, '$1').replace(/(\d)\.(\d)/g, '$1\u0001$2').replace(/[`~!@#$%^&*()_+=\[\]{}|\\;:'",.<>\/?，。！？、；：“”‘’（）【】《》…—·\-]/g, ' ').replace(/\u0001/g, '.');   // 2.0 / 1.0 这种版本号别被拆开
    STOP_WORDS.forEach(function (w) { if (w.length >= 2) s = s.split(w).join(' '); });
    var out = [], rest = [], seen = {};
    var push = function (t, w, kind) { if (seen[t]) return; seen[t] = 1; var alts = [{ t: t, w: 1 }]; (SYN[t] || []).forEach(function (v) { if (!seen[v]) alts.push({ t: v, w: 0.75 }); }); out.push({ t: t, w: w, kind: kind, alts: alts }); };
    var i = 0, buf = '';
    while (i < s.length) {
      var hit = null;
      if (/[a-z0-9]/.test(s[i])) {
        var m = /^[a-z0-9_.]+/.exec(s.slice(i));
        if (buf) { rest.push(buf); buf = ''; }
        var w0 = m[0].replace(/\.+$/, '');
        if (w0.length >= 2 || /[a-z]/.test(w0)) push(w0, DICT.has(w0) ? 1.1 : 0.9, 'en');
        i += m[0].length; continue;
      }
      for (var L = Math.min(MAXLEN, s.length - i); L >= 2; L--) { var t = s.substr(i, L); if (DICT.has(t)) { hit = t; break; } }
      if (hit) {
        if (buf) { rest.push(buf); buf = ''; }
        push(hit, 1 + Math.min(hit.length, 6) * 0.08, 'dict');
        if (hit.length >= 3 && out.length && out[out.length - 1].t === hit) {
          var subs = [], p = 0, nd = 0;
          while (p < hit.length) {
            var sh = null;
            for (var L2 = Math.min(hit.length - 1, MAXLEN, hit.length - p); L2 >= 2; L2--) { var tt = hit.substr(p, L2); if (DICT.has(tt) && STOP_WORDS.indexOf(tt) < 0) { sh = tt; break; } }
            if (sh) { subs.push({ t: sh, kind: 'dict' }); nd++; p += sh.length; }
            else { var m2 = /^[a-z0-9_.]+/.exec(hit.slice(p)); if (m2) { subs.push({ t: m2[0], kind: 'en' }); nd++; p += m2[0].length; } else { if (/[\u4e00-\u9fa5]/.test(hit[p]) && STOP_CH.indexOf(hit[p]) < 0) subs.push({ t: hit[p], kind: 'ch' }); p++; } }
          }
          var U = out[out.length - 1];
          if (nd >= 2 || (nd >= 1 && subs.length >= 2)) {
            U.subs = subs;
            subs.forEach(function (x) { if (x.kind !== 'ch' && !U.alts.some(function (a) { return a.t === x.t; })) U.alts.push({ t: x.t, w: 0.6 }); });
          }
        }
        i += hit.length;
      }
      else { buf += s[i]; i++; }
    }
    if (buf) rest.push(buf);
    if (/[加减扣涨掉增][0-9一二三四五六七八九十百]+|[\u4e00-\u9fa5][+＋\-－][0-9]+|[0-9]+点(?!击)/.test(nz(q)) && !/^[0-9+\-*/=×÷\s]+(等于|是)/.test(nz(q)) && !seen['变量计算']) push('变量计算', 1.1, 'dict');
    rest.forEach(function (seg) {
      seg = seg.split('').filter(function (c) { return STOP_CH.indexOf(c) < 0 && c !== ' '; }).join('');
      if (seg.length >= 2) for (var j = 0; j < seg.length - 1; j++) push(seg.substr(j, 2), 0.55, 'bi');
      for (var k = 0; k < seg.length; k++) if (/[\u4e00-\u9fa5]/.test(seg[k])) push(seg[k], 0.22, 'ch');
    });
    return out;
  }

  var K1 = 1.2, B = 0.6;
  function bm(tf, len, avg) { return tf ? tf * (K1 + 1) / (tf + K1 * (1 - B + B * len / Math.max(1, avg))) : 0; }

  function rank(list, fields, us) {
    var N = list.length; if (!N) return [];
    // 每个检索词的 df/idf
    var idf = {};
    us.forEach(function (u) { u.alts.forEach(function (a) {
      if (idf[a.t] !== undefined) return;
      var df = 0; for (var i = 0; i < N; i++) { var it = list[i]; for (var f = 0; f < fields.length; f++) if (it[fields[f][0]].indexOf(a.t) >= 0) { df++; break; } }
      idf[a.t] = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    }); });
    var total = 0; us.forEach(function (u) { total += u.w * idf[u.t]; });
    var res = [];
    for (var i = 0; i < N; i++) {
      var it = list[i], sc = 0, cov = 0, covStrong = 0;
      for (var g = 0; g < us.length; g++) {
        var u = us[g], best = 0, bestStrong = 0;
        for (var a = 0; a < u.alts.length; a++) {
          var al = u.alts[a], part = 0, strong = 0;
          for (var f = 0; f < fields.length; f++) {
            var F = fields[f], txt = it[F[0]], tf = count(txt, al.t);
            if (tf) { part += F[1] * bm(tf, txt.length, AVG[F[2]]); if (F[3]) strong = 1; }
          }
          var v = part * al.w * idf[al.t];
          if (v > best) best = v;
          if (part && strong) bestStrong = Math.max(bestStrong, al.w);
          else if (part) bestStrong = Math.max(bestStrong, al.w * 0.1);
        }
        sc += best * u.w;
        if (best > 0) cov += u.w * idf[u.t] * Math.min(1, bestStrong + 0.3);
      }
      if (sc > 0) res.push({ i: i, s: sc, cov: total ? cov / total : 0 });
    }
    res.sort(function (x, y) { return y.s - x.s; });
    return res;
  }

  var DF2 = {};
  function bigramLive(t) {
    if (DF2[t] === undefined) {
      var n = 0;
      for (var i = 0; i < FAQ.length && n < 2; i++) if (FAQ[i]._q.indexOf(t) >= 0 || FAQ[i]._k.indexOf(t) >= 0 || FAQ[i]._a.indexOf(t) >= 0) n++;
      for (var j = 0; j < CH.length && n < 2; j++) if (CH[j]._x.indexOf(t) >= 0 || CH[j]._p.indexOf(t) >= 0) n++;
      DF2[t] = n >= 2;
    }
    return DF2[t];
  }
  function search(q, prevQ) {
    var us = units(q).filter(function (u) { return u.kind !== 'bi' || bigramLive(u.t); });
    var meaningful = us.filter(function (u) { return u.kind === 'dict' || u.kind === 'en'; }).length;
    var follow = /^(那|还有|它|这个|那个|然后|如果|要是|再|也|另外|并且|而且|但是|可是|为什么|为啥|怎么不|能不能|可以)/.test(nz(q).trim()) || nz(q).trim().length <= 5;
    if (prevQ && follow && meaningful <= 1 && nz(q).length <= 14) {
      units(prevQ).forEach(function (u) { if ((u.kind === 'dict' || u.kind === 'en') && !us.some(function (x) { return x.t === u.t; })) { u.w *= 0.6; u.carry = 1; us.push(u); } });
    }
    var faq = rank(FAQ, [['_q', 3, 'q', 1], ['_k', 2.4, 'k', 1], ['_a', 0.6, 'a', 0]], us);
    var ch = rank(CH, [['_t', 1.4, 't', 1], ['_p', 2, 'p', 1], ['_x', 1, 'x', 0], ['_i', 0.25, 'i', 0]], us);
    var site = rank(SITE, [['_t', 1, 't', 1]], us);
    return { units: us, faq: faq.slice(0, 24), chAll: ch, ch: ch.slice(0, 10), site: site.slice(0, 5), neg: NEG_HINT.test(q) };
  }

  // 反向校验：问答自己的关键词有多少出现在用户问题里
  var IDF_F = {};
  function idfF(t) {
    if (IDF_F[t] === undefined) { var df = 0; for (var i = 0; i < FAQ.length; i++) if (FAQ[i]._q.indexOf(t) >= 0 || FAQ[i]._k.indexOf(t) >= 0) df++; IDF_F[t] = Math.log(1 + (FAQ.length - df + 0.5) / (df + 0.5)); }
    return IDF_F[t];
  }
  var GENERIC = /^(设置|设定|添加|创建|新建|修改|编辑|使用|操作|调整|弄|做|加|用|里|进行|实现|功能|东西|内容)$/;
  function revOne(us, qs, qus) {
    var tot = 0, hit = 0;
    us.forEach(function (u) {
      if (u.kind === 'ch') return;
      var w = u.w * idfF(u.t) * (GENERIC.test(u.t) ? 0.3 : 1); tot += w;
      var m = 0;
      u.alts.forEach(function (a) {
        if (qs.indexOf(a.t) >= 0) m = Math.max(m, a.w);
        qus.forEach(function (x) { x.alts.forEach(function (b) { if (b.t === a.t) m = Math.max(m, a.w * b.w); }); });
      });
      hit += w * Math.min(1, m);
    });
    return tot ? hit / tot : 0;
  }
  // 用户问题的主要词有多少被这句覆盖
  function fwdOne(us, phrase, qus) {
    var tot = 0, hit = 0, ps = nz(phrase);
    qus.forEach(function (u) {
      if (u.kind === 'ch' || u.carry) return;
      var w = u.w * idfF(u.t); tot += w;
      var m = 0;
      u.alts.forEach(function (a) {
        if (ps.indexOf(a.t) >= 0) m = Math.max(m, a.w);
        us.forEach(function (x) { x.alts.forEach(function (b) { if (b.t === a.t) m = Math.max(m, a.w * b.w); }); });
      });
      hit += w * Math.min(1, m);
    });
    return tot ? hit / tot : 0;
  }
  function F1(a, b) { return a + b ? 2 * a * b / (a + b) : 0; }
  function mkUnit(t, w, kind) { var alts = [{ t: t, w: 1 }]; (SYN[t] || []).forEach(function (v) { alts.push({ t: v, w: 0.75 }); }); return { t: t, w: w, kind: kind, alts: alts }; }
  function fine(us) {
    var out = [], seen = {};
    us.forEach(function (u) {
      if (!u.subs || SYN[u.t]) { if (!seen[u.t]) { seen[u.t] = 1; out.push(u); } return; }
      u.subs.forEach(function (x) { if (seen[x.t]) return; seen[x.t] = 1; var nu = mkUnit(x.t, x.kind === 'ch' ? 0.22 : u.w, x.kind); if (u.carry) nu.carry = 1; out.push(nu); });
    });
    return out;
  }
  // 用户的词有多少落在一段文字里（按同义词/子词权重）
  function fwdText(qus, txt) {
    var tot = 0, hit = 0;
    qus.forEach(function (u) {
      if (u.kind === 'ch' || u.carry) return;
      var w = u.w * idfF(u.t); tot += w;
      var m = 0; u.alts.forEach(function (a) { if (txt.indexOf(a.t) >= 0) m = Math.max(m, a.w); });
      hit += w * m;
    });
    return tot ? hit / tot : 0;
  }
  function prepFaq(f) {
    if (f._uq) return;
    f._uq = fine(units(f.q));
    f._sq = f.q.split(/[？?！!]/).filter(function (x) { return x.trim().length >= 2; }).map(function (p, i) {
      var u = fine(units(p)), n = u.filter(function (x) { return x.kind !== 'ch'; }).length;
      return { u: u, k: i === 0 ? 1 : n >= 2 ? 0.85 : 0.6 };
    });
    f._uk = (f.k || []).concat(f.al || []).map(function (p) { var u = fine(units(p)); return { u: u, k: f.tag === 'plan' ? 0.92 : u.filter(function (x) { return x.kind !== 'ch'; }).length >= 2 ? 0.85 : 0.6 }; });
    f._qk = f._q + ' / ' + f._k;
    // 问题里有几个「具体主题词」（不算编辑器/2.0/新手这类泛词）：泛问题不该被具体问答抢答
    f._tp = f.bq ? 0 : units(f.q).filter(function (u) { return (u.kind === 'dict' || u.kind === 'en') && !BROAD.test(u.t) && !GENERIC.test(u.t); }).length;
  }
  // 问答的问题+标签里，盖住了用户问题里多少具体主题词（按词的稀有程度加权）
  function topicCov(f, tq) {
    var tot = 0, hit = 0;
    tq.forEach(function (u) { var w = idfF(u.t); tot += w; if (u.alts.some(function (a) { return f._qk.indexOf(a.t) >= 0; })) hit += w; });
    return tot ? hit / tot : 1;
  }
  // 泛词：只说了「编辑器怎么用」「新手从哪开始」这种，没说具体功能
  var BROAD = /^(编辑器|编辑器2\.0|编辑器1\.0|2\.0|1\.0|新版编辑器|新编辑器|老编辑器|旧版编辑器|新版|旧版|老版|纯净版|纯净版编辑器|clean|clean编辑器|点点|点点穿书|点点编辑器|作品|书|书籍|作者|新手|新手必看|小白|教程|入门|上手|基础|功能|写作|创作|写书|做书|互动小说|小说|第一本|第一本书|第一步|从哪开始|从哪开始学|开始|学习|流程|步骤|区别|编辑|读者|玩家|剧情|写剧情)$/;
  var V2RE = /2\.0|二点零|纯净版|clean|自由文本|格式转换/i, V1RE = /1\.0|一点零|老编辑器|旧版|老版|旧编辑器|旧的那个|没升级|v1/i;
  // 一条问答和用户问题有多像：正向（用户的词在问答的问题+标签里）× 反向（问答的问题/某个标签被用户问到）
  function faqMatch(f, qs, qus) {
    prepFaq(f);
    qus = fine(qus);
    var fwd = fwdText(qus, f._qk);
    var rq = revOne(f._uq, qs, qus);
    f._sq.forEach(function (x) { rq = Math.max(rq, revOne(x.u, qs, qus) * x.k); });
    var rk = 0;
    f._uk.forEach(function (x) { if (x.u.some(function (u) { return u.kind !== 'ch'; })) rk = Math.max(rk, revOne(x.u, qs, qus) * x.k); });
    return { fwd: fwd, rev: Math.max(rq, rk), f1: F1(fwd, Math.max(rq, rk)) };
  }

  // 问法：how 怎么做/在哪，what 是什么/区别，why 为什么/不生效
  function intent(q) {
    q = nz(q);
    if (/为什么|为啥|怎么不|怎么没|不生效|没反应|不显示|不出来|报错|失败|不了|没用|不对|错误|异常|消失|没变化|不见了|无效|停不下来|关不掉|删不掉|卖不动|卖不出|没人买|一直转|转圈|卡住|卡死|是空的|不更新|没更新|还是旧|还是0|断了|没声音|没有声音|不响|没声|听不到|看不到|没出来|不出现|没显示|没效果/.test(q)) return 'why';
    if (/是什么|啥是|什么是|什么意思|啥意思|区别|不同|作用|干嘛|干什么|有什么用|有啥用|是啥|能做什么|适合|什么场景|哪些场景|用在哪|用途|好处/.test(q)) return 'what';
    if (/怎么|如何|怎样|咋|在哪|哪里|入口|步骤|方法|能不能|可以|能否|想要|要/.test(q)) return 'how';
    return '';
  }
  function isVideoFaq(f) { return /^想看/.test(f.q) || (/视频/.test(f.q) && /\d{1,2}[:：]\d{2}/.test(f.a)); }

  var PLAN_RE = /(做|实现|搭建|搭|设计|规划|弄|加)(一个|个|一套|套|出|点)?.{0,12}(系统|玩法|机制|界面|面板|框架)|方案|流程|从零|整套|整本|整书|怎么安排|思路|背包|签到|抽卡|战斗|成就|任务清单|排行榜|合成|地图探索|商店|图鉴|周目|解谜|数值卡点|养成|多结局|累计消费|累消|随机事件|可攻略|换装玩法|日常循环|恋爱线|攻略线|道具栏|物品栏|主界面|多男主|多女主|多个男主|多个女主|第一次写|第一本书|升级系统|结局回收|结局图鉴/;
  function isPlan(q) { return PLAN_RE.test(nz(q)); }
  function lead(s) {
    s = String(s || '').replace(/^想[^，：:。]{2,30}时看[，：:]/, '').replace(/^面向[^，]{2,20}，/, '');
    var i = s.search(/[，,；](适合|供|新手从零|需要|需|想)/); if (i > 12) s = s.slice(0, i);
    return s.replace(/^(讲解|介绍|教你|演示|讲)(了)?/, '').replace(/^如何/, '').replace(/[。，；]+$/, '');
  }
  function compose(q, r) {
    var us = r.units;
    if (!us.some(function (u) { return (u.kind === 'dict' || u.kind === 'en' || u.kind === 'bi') && !u.carry; })) return null;
    var byDoc = {}, top = 0;
    (r.chAll || r.ch).slice(0, 40).forEach(function (x) { var d = CH[x.i].d; if (x.cov >= 0.3 && (!byDoc[d] || x.s > byDoc[d])) byDoc[d] = x.s; if (x.s > top) top = x.s; });
    var dr = rank(DOCS, [['_t', 2, 'dt', 1], ['_s', 1.2, 'ds', 1], ['_o', 1, 'do', 1]], us), dtop = dr.length ? dr[0].s : 0;
    var sc = {};
    Object.keys(byDoc).forEach(function (d) { sc[d] = 0.6 * byDoc[d] / (top || 1); });
    dr.slice(0, 12).forEach(function (x) { if (x.cov >= 0.3) sc[x.i] = (sc[x.i] || 0) + 0.4 * x.s / (dtop || 1); });
    var ids = Object.keys(sc).map(Number).sort(function (a, b) { return sc[b] - sc[a]; });
    if (!ids.length) return null;
    var best = sc[ids[0]];
    ids = ids.filter(function (d) { return sc[d] >= best * 0.4; }).slice(0, 6);
    var video = ids.filter(function (d) { return /^【视频】/.test(DOCS[d].t); }).slice(0, 1);
    var steps = ids.filter(function (d) { return !/^【视频】/.test(DOCS[d].t) && !DOCS[d].nolink; }).slice(0, 5).sort(function (a, b) { return DOCS[a]._ord - DOCS[b]._ord; });
    if (steps.length < 2) return null;
    var lines = ['这个玩法教程里没有专门讲，下面几篇跟它最相关，可以先看看：'];
    steps.forEach(function (d) { lines.push('· 《' + DOCS[d].t + '》' + (DOCS[d].s ? '：' + lead(DOCS[d].s) + '。' : '')); });
    if (video.length) lines.push('想看完整演示，可以看《' + DOCS[video[0]].t + '》。');
    // 相近的现成方案
    var near = r.faq.filter(function (x) { return FAQ[x.i].tag === 'plan' && x.cov >= 0.3; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 3).map(function (x) { return FAQ[x.i].q; });
    return { text: lines.join('\n'), d: steps.concat(video), near: near };
  }

  // 按意思找：问答向量（int8），每条问答取它所有问法里最像的
  var VEC = null;
  function b64(s, T) { var bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'); var u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); }
  function setVec(V) { if (!V || !FAQ.length) { VEC = null; return; } VEC = { dim: V.dim, n: V.n, scale: V.scale, data: b64(V.data, Int8Array), owner: b64(V.owner, Uint16Array) }; }
  function setVecBin(buf) {
    var dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'BVEC') return false;
    var dim = dv.getUint16(6, true), n = dv.getUint32(8, true), scale = dv.getUint32(12, true);
    var off = 16 + n * 2; if (off % 4) off += 2;
    var owner = new Uint16Array(buf, 16, n);
    var max = 0; for (var i = 0; i < n; i++) if (owner[i] > max) max = owner[i];
    if (max >= FAQ.length) return false;
    VEC = { dim: dim, n: n, scale: scale, owner: owner, data: new Int8Array(buf, off, n * dim) };
    return true;
  }
  function hasVec() { return !!VEC; }
  function semSearch(qv) {
    if (!VEC || !qv) return null;
    var D = VEC.dim, best = new Float32Array(FAQ.length), i, j, s, o;
    for (i = 0; i < VEC.n; i++) { s = 0; o = i * D; for (j = 0; j < D; j++) s += VEC.data[o + j] * qv[j]; s /= VEC.scale; var f = VEC.owner[i]; if (s > best[f]) best[f] = s; }
    return best;
  }

  // 决定怎么答
  function ask(q, opt) {
    opt = opt || {};
    var r = search(q, opt.prev);
    var qs = nz(q), qus = r.units;
    var sem = semSearch(opt.qv);
    if (sem) {
      var have = {}; r.faq.forEach(function (x) { have[x.i] = x; });
      var order = []; for (var si = 0; si < sem.length; si++) order.push(si);
      order.sort(function (a, b) { return sem[b] - sem[a]; });
      order.slice(0, 12).forEach(function (fi) { if (!have[fi]) { var nx = { i: fi, s: 0, cov: 0 }; r.faq.push(nx); have[fi] = nx; } });
      r.semTop = sem[order[0]];
    }
    var it = intent(q), wantVideo = /视频|录屏|看.{0,4}演示/.test(qs), planQ = isPlan(q);
    // 问题里的具体主题词（追问时带上一题的也算）；一个都没有、而且词典外剩下的字也很少（≤3 个）= 泛问题
    // （「穿了婚纱想触发特殊剧情」这种，具体的词不在词典里，但剩下好几个字，不算泛问题）
    var topicQ = qus.filter(function (u) { return (u.kind === 'dict' || u.kind === 'en') && !BROAD.test(u.t) && !GENERIC.test(u.t) && !/^[0-9.]+$/.test(u.t); });
    var restCh = qus.filter(function (u) { return u.kind === 'ch' && !u.carry; }).length;
    var broadQ = !topicQ.length && restCh <= 3;
    var qv2 = V2RE.test(q), qv1 = !qv2 && V1RE.test(q);
    var tcMax = 0;
    if (topicQ.length) r.faq.forEach(function (x) { prepFaq(FAQ[x.i]); x.tc = topicCov(FAQ[x.i], topicQ); if (x.tc > tcMax) tcMax = x.tc; });
    r.faq.forEach(function (x) {
      var F = FAQ[x.i], m = faqMatch(F, qs, qus);
      x.rev = m.rev; x.fwd = m.fwd; x.f1 = m.f1;
      if (sem) { x.sem = sem[x.i]; var sv = Math.max(0, Math.min(1, (x.sem - 0.5) / 0.35)); if (qs.length <= 14 && x.rev < 0.65 && !(x.sem >= 0.97)) sv *= 0.85; x.f1 = Math.max(x.f1 * 0.55 + sv * 0.45, sv * 0.92); }   // 12-24：和某条问答挂的问法几乎一字不差（向量 ≥0.97）就直接认这条，别被句子短的问答按字面抢走
      if (broadQ && F._tp > 0 && !(x.sem >= 0.9)) x.f1 *= 0.72;   // 意思几乎一样（向量 ≥0.9）就不当泛问题压分           // 泛问题别拿具体功能的问答来答
      if (!broadQ && F.bq && !(x.tc >= 0.99)) x.f1 *= 0.85;               // 问的是具体功能，别拿总览来答
      if (qs.length <= 5 && !it && F.q.length > 10) x.f1 *= 1 - Math.min(0.1, 0.006 * (F.q.length - 10));   // 只打了个词：先给讲这个功能本身的，别给细枝末节
      if (tcMax > 0) x.f1 *= 0.76 + 0.24 * (x.tc / tcMax);   // 别的问答盖住了用户说的功能词，这条没盖住 → 往后排
      if ((qv2 && F.ver === '1.0') || (qv1 && F.ver === '2.0')) x.f1 *= 0.86;
      if (qv1 && F.ver === '1.0') x.f1 *= 1.08;   // 明说老版/1.0，优先给 1.0 的做法
      if (F.neg) { if (!F._negRe) F._negRe = new RegExp(F.neg); if (F._negRe.test(qs)) x.f1 *= 0.6; }      // 问题里有和这条相反的意思（如问「总分总」却是「总分」那条）
      if (F.need) { if (!F._needRe) F._needRe = new RegExp(F.need); if (!F._needRe.test(qs)) x.f1 *= 0.85; }  // 这条只适合问题里带某些词时（如明说 1.0）   // 问的是 2.0 就少拿 1.0 的做法
      if (planQ && F.tag === 'plan') x.f1 *= 1.08;
      var fi = intent(F.q);
      if (it && fi && it !== fi) x.f1 *= (it === 'what' && fi === 'how') ? 0.9 : (it === 'why' && fi === 'how') ? 0.9 : (it === 'how' && fi === 'what') ? 0.84 : 0.78;
      if (isVideoFaq(F) && !wantVideo) x.f1 *= 0.8;
      if (F.tag === 'plan' && !planQ) x.f1 *= 0.85;
      if (x.sem >= 0.97 && !(F._negRe && F._negRe.test(qs))) x.f1 = Math.max(x.f1, 1.1);   // 12-24：问法和这条挂的别问法几乎一字不差就认这条（放在所有扣分之后；明确相反意思的除外）
    });
    var srt = r.faq.slice().sort(function (a, b) { return (b.f1 - a.f1) || (b.s - a.s); });
    var fb = srt[0], gap = fb && srt[1] ? fb.f1 - srt[1].f1 : 1;
    var key = qus.filter(function (u) { return (u.kind === 'dict' || u.kind === 'en' || u.kind === 'bi') && !u.carry; });
    var tkey = topicQ.filter(function (u) { return !u.carry; });   // 具体主题词（词典词）；没有就退回全部关键词
    var keyHit = function (it, fields, ks) { return (ks || key).some(function (u) { return u.alts.some(function (a) { return fields.some(function (fd) { return it[fd].indexOf(a.t) >= 0; }); }); }); };
    // 摘原文：要命中具体主题词；泛问题不摘原文（容易摘到不相干的小节）
    var c0 = (broadQ || !tkey.length) ? null : r.ch.filter(function (x) { return keyHit(CH[x.i], ['_t', '_p', '_x'], tkey); })[0];
    var offTopic = sem && r.semTop < 0.8 && !key.some(function (u) { return (u.kind === 'dict' || u.kind === 'en') && !/^[0-9.]+$/.test(u.t); });
    // 12-23：新教程里有叫「今天」的变量，闲聊问天气被摘了签到教程原文；这类闲聊直接不答
    if (/天气|下雨了?吗|会下雨|吃饭了|吃了吗|几岁了/.test(q) && !/音效|背景|素材|特效|变量|选项|剧情|立绘|提示词|怎么[做加写画]/.test(q)) offTopic = true;
    if (offTopic) { fb = null; c0 = null; }
    if (fb && !keyHit(FAQ[fb.i], ['_q', '_k'], tkey.length ? tkey : key) && !(fb.sem >= 0.78)) fb = null;
    if (fb && broadQ && !(fb.sem >= 0.8 || (FAQ[fb.i].bq && fb.rev >= 0.6))) fb = null;   // 泛问题：要么意思很像，要么问答本身就是在问这个大问题
    var out = { q: q, r: r, kind: 'none' };
    var cs = c0 ? c0.s : 0;
    var chunkStrong = false;
    if (c0) {
      var cp = CH[c0.i]._t + ' ' + CH[c0.i]._p, qf = fine(qus).filter(function (u) { return u.kind === 'dict' || u.kind === 'en'; });
      var inPath = qf.filter(function (u) { return u.alts.some(function (a) { return cp.indexOf(a.t) >= 0; }); }).length;
      chunkStrong = c0.cov >= 0.85 && qf.length >= 2 && inPath === qf.length;
    }
    // 前几名讲的是同一篇教程的事（意思也够像），给首选比什么都不答强
    var agree = false;
    if (fb && sem && fb.f1 >= 0.5 && fb.sem >= 0.6 && srt[1] && srt[2] && (fb.f1 >= 0.6 || Math.max(fb.sem, srt[1].sem || 0) >= 0.68)) {
      var d0 = FAQ[fb.i].d || [];
      agree = [srt[1], srt[2]].filter(function (x) { return x.f1 >= 0.45 && (FAQ[x.i].d || []).some(function (d) { return d0.indexOf(d) >= 0; }); }).length >= 1;
    }
    // 方案题：现成方案的问题整句都被问到了（rev 高），意思也沾边，就给这份方案（标「拿不准」）
    var soleOk = fb && fb.fwd >= 0.95 && gap >= 0.3 && fb.f1 >= 0.55;   // 问题里的词它全有、别的都差得远
    var clearOk = fb && fb.f1 >= 0.6 && gap >= 0.2 && fb.fwd >= 0.8;     // 用户的词基本都被它盖住，而且明显领先第二名
    var whyOk = fb && it === 'why' && intent(FAQ[fb.i].q) === 'why' && fb.fwd >= 0.95 && fb.f1 >= 0.6;   // 排错题：问题词全被一条排错问答盖住
    var planOk = fb && planQ && FAQ[fb.i].tag === 'plan' && fb.rev >= 0.85 && fb.f1 >= 0.5 && fb.sem >= 0.65;
    if (fb && (fb.f1 >= 0.7 || (fb.f1 >= 0.62 && gap >= 0.08 && fb.rev >= 0.85) || agree || planOk || soleOk || clearOk || whyOk) && !(chunkStrong && fb.f1 < 0.84)) out.kind = 'faq';
    else if (c0 && c0.cov >= 0.5 && cs >= 3) out.kind = 'chunk';
    // 向量不够像、和第二名分不开、词面也弱：不硬答
    var weak = out.kind === 'faq' && !planOk && !whyOk && fb.sem < 0.78 && gap < 0.04 && fb.f1 < 0.7;
    if (weak) out.kind = (c0 && c0.cov >= 0.5 && cs >= 3) ? 'chunk' : 'none';
    out.dbg = { agree: agree, weak: weak, gap: gap };
    var f0 = fb;
    if (out.kind === 'faq') {
      out.faq = FAQ[f0.i]; out.score = f0;
      out.unsure = f0.f1 < 0.7;                                     // 靠「同篇互证/领先很多」勉强选中的，提示可能不是想问的
      if (!qv1 && !qv2 && out.faq.ver && !/^[^\n]{0,40}(1\.0|2\.0|一点零|二点零)/.test(out.faq.a)) out.verHead = out.faq.ver;   // 没说版本、回答开头也没提：先标明是哪个版本的做法
      if (qv2 && out.faq.ver === '1.0') out.verNote = '1.0';        // 问 2.0 却只有 1.0 的做法
    }
    if (out.kind === 'chunk') { out.chunk = CH[c0.i]; out.score = c0; }
    if (planQ && out.kind !== 'faq' && !chunkStrong) {
      var cp2 = compose(q, r);
      if (cp2) { out.kind = 'compose'; out.compose = cp2; out.faq = null; out.chunk = null; }
    }
    // 相关问题（别重复主答案）
    out.more = r.faq.filter(function (x) { return x.cov >= 0.35 && x.rev >= 0.3 && !(out.kind === 'faq' && x === f0) && (planQ || FAQ[x.i].tag !== 'plan'); }).slice(0, 3).map(function (x) { return FAQ[x.i]; });
    if (weak) out.more = srt.filter(function (x) { return x.f1 >= 0.45 && (planQ || FAQ[x.i].tag !== 'plan'); }).slice(0, 3).map(function (x) { return FAQ[x.i]; });
    // 相关小节
    out.chunks = r.ch.filter(function (x) { return x.cov >= 0.3; }).slice(0, 4).map(function (x) { return CH[x.i]; });
    out.docs = [];
    var seen = {};
    r.ch.slice(0, 8).forEach(function (x) { var d = CH[x.i].d; if (!seen[d] && x.cov >= 0.3 && !DOCS[d].nolink) { seen[d] = 1; out.docs.push(DOCS[d]); } });
    out.site = r.site.filter(function (x) { return x.cov >= 0.5 && /^https?:/.test(SITE[x.i].u || ''); }).map(function (x) { return SITE[x.i]; });
    if (!key.length) { out.docs = []; out.more = []; out.chunks = []; }
    if (broadQ && out.kind === 'none') {   // 泛泛一问没答上：别乱推教程，给几条入门总览让作者点
      out.docs = []; out.chunks = []; out.broad = true;
      var ov = srt.filter(function (x) { return FAQ[x.i].bq; }).map(function (x) { return FAQ[x.i]; });
      FAQ.forEach(function (f) { if (f.bq && f.g === 'm_overview' && ov.indexOf(f) < 0) ov.push(f); });
      out.more = ov.slice(0, 4);
    }
    // 话题兜底：问的明显是某类事（比如分线/分支），但没对上具体问答 → 给这一类的总入口，再列这一类里最接近的几条让作者点
    if (out.kind !== 'faq' && !offTopic) {
      var tp = topicOf(qs);
      if (tp) {
        out.kind = 'faq'; out.faq = tp.hub; out.chunk = null; out.compose = null; out.topic = tp.id; out.unsure = false;
        var fam = srt.filter(function (x) { return tp.fam.indexOf(FAQ[x.i]) >= 0 && FAQ[x.i] !== tp.hub; }).slice(0, 3).map(function (x) { return FAQ[x.i]; });
        out.more = fam.length ? fam : tp.fam.filter(function (f) { return f !== tp.hub; }).slice(0, 3);
      }
    }
    return out;
  }
  // 话题表（pack.js 打进 kb.topics）：{ id, re: 正则字符串, hub: 总入口问题, fam: [同类问题] }
  var TOPICS = null;
  function topicOf(qs) {
    if (TOPICS === null) {
      TOPICS = [];
      (KB.topics || []).forEach(function (t) {
        var hub = FAQ.filter(function (f) { return f.q === t.hub; })[0]; if (!hub) return;
        var fam = FAQ.filter(function (f) { return (t.fam || []).indexOf(f.q) >= 0; });
        TOPICS.push({ id: t.id, re: new RegExp(t.re), hub: hub, fam: [hub].concat(fam) });
      });
    }
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].re.test(qs)) return TOPICS[i];
    return null;
  }

  // 给模型用的资料包
  function context(q, prev, nf, nc) {
    var a = ask(q, { prev: prev });
    var items = [];
    a.r.faq.slice().sort(function (x, y) { return y.f1 - x.f1; }).filter(function (x) { return x.f1 >= 0.35; }).slice(0, nf || 4).forEach(function (x) {
      var f = FAQ[x.i]; items.push({ type: 'faq', title: f.q, text: f.a, d: f.d || [], site: f.tag === 'site' });
    });
    a.r.ch.filter(function (x) { return x.cov >= 0.25; }).slice(0, nc || 6).forEach(function (x) {
      var c = CH[x.i], d = DOCS[c.d]; items.push({ type: 'doc', title: d.t + (c.p ? ' › ' + c.p : ''), text: c.t, d: [c.d] });
    });
    return items;
  }

  // 某一篇里跟问题最相关的几段 / 几条问答
  function docChunks(d, q, n) {
    var list = CH.filter(function (c) { return c.d === d; });
    if (!list.length) return [];
    var r = rank(list, [['_p', 2, 'p', 1], ['_x', 1, 'x', 0]], units(q || ''));
    var out = r.slice(0, n).map(function (x) { return list[x.i]; });
    if (!out.length) out = list.slice(0, n);
    return out.sort(function (a, b) { return CH.indexOf(a) - CH.indexOf(b); });
  }
  function docFaqs(d, q, n) {
    var list = FAQ.filter(function (f) { return f.tag !== 'plan' && (f.d || []).indexOf(d) >= 0; });
    if (!list.length) return [];
    var r = rank(list, [['_q', 3, 'q', 1], ['_k', 2.4, 'k', 1], ['_a', 0.6, 'a', 0]], units(q || ''));
    return r.slice(0, n).map(function (x) { return list[x.i]; });
  }
  // 全部教程目录（给模型看）
  function mapText() {
    var lines = DOCS.map(function (D, i) { return D.nolink ? '[' + i + '] （内部参考资料：' + (D.s || D.t) + '。内容可以用来回答，但不是教程站上的教程：回答里不要提它的名字，也不要用《》引用它）' : '[' + i + '] 《' + D.t + '》' + (D.s ? '：' + D.s : '') + (D.o ? '（小节：' + D.o + '）' : ''); });
    SITE.forEach(function (st) { if (/^https?:/.test(st.u || '') && !DOCS.some(function (D) { return D.t === st.t; })) lines.push('[-] 《' + st.t + '》（只有标题，没收录正文，只能推荐去看）'); });
    return lines.join('\n');
  }

  function docByTitle(t) {
    var n = nz(t).replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
    for (var i = 0; i < DOCS.length; i++) { var a = nz(DOCS[i].t).replace(/[^\u4e00-\u9fa5a-z0-9]/g, ''); if (a === n) return DOCS[i]; }
    for (var j = 0; j < DOCS.length; j++) { var b = nz(DOCS[j].t + (DOCS[j].t2 || '')).replace(/[^\u4e00-\u9fa5a-z0-9]/g, ''); if (n.length >= 4 && b.indexOf(n.slice(0, 8)) >= 0) return DOCS[j]; }
    return null;
  }

  return { setVec: setVec, setVecBin: setVecBin, hasVec: hasVec, isPlan: isPlan, compose: compose, docChunks: docChunks, docFaqs: docFaqs, mapText: mapText, intent: intent, init: init, units: units, search: search, ask: ask, context: context, docByTitle: docByTitle, nz: nz, get kb() { return KB; } };
});
