/* ============================================================================
1. SHARED CHECKERS CORE (Used by Main Thread & Inline Web Worker)
   ============================================================================ */
function createCheckersCore() {
  const EMPTY = 0;
  const RM = 1, RK = 2;   // Red Man, Red King (Player 1, moves up: r - 1)
  const BM = -1, BK = -2; // Black Man, Black King (Player 2 / AI, moves down: r + 1)

  const P1_DIRS = [[-1, -1], [-1, 1]];
  const P2_DIRS = [[1, -1], [1, 1]];
  const ALL_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  // 64-bit Zobrist Hashing (two 32-bit unsigned ints)
  let seed = 0x9e3779b9;
  function rand32() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  }

  const zPieceLo = new Uint32Array(5 * 64);
  const zPieceHi = new Uint32Array(5 * 64);
  for (let i = 0; i < 5 * 64; i++) {
    zPieceLo[i] = rand32();
    zPieceHi[i] = rand32();
  }
  const zSideLo = rand32();
  const zSideHi = rand32();

  function computeHash(state) {
    let lo = 0, hi = 0;
    const b = state.board;
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq];
      if (p !== 0) {
        const idx = (p + 2) * 64 + sq;
        lo ^= zPieceLo[idx];
        hi ^= zPieceHi[idx];
      }
    }
    if (state.turn === -1) {
      lo ^= zSideLo;
      hi ^= zSideHi;
    }
    state.hLo = lo >>> 0;
    state.hHi = hi >>> 0;
  }

  function createInitialState() {
    const board = new Int8Array(64);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (((r + c) & 1) === 1) {
          const sq = (r << 3) | c;
          if (r < 3) board[sq] = BM;
          else if (r > 4) board[sq] = RM;
        }
      }
    }
    const state = {
      board,
      turn: 1,
      halfmove: 0,
      hLo: 0,
      hHi: 0
    };
    computeHash(state);
    return state;
  }

  function cloneState(s) {
    return {
      board: new Int8Array(s.board),
      turn: s.turn,
      halfmove: s.halfmove,
      hLo: s.hLo,
      hHi: s.hHi
    };
  }

  function findJumpPaths(b, sq, piece, turn, path, caps, capPieces, outMoves) {
    const isKing = piece === RK || piece === BK;
    const dirs = isKing ? ALL_DIRS : (turn === 1 ? P1_DIRS : P2_DIRS);
    const promoRow = turn === 1 ? 0 : 7;
    const r = sq >> 3;
    const c = sq & 7;
    let extended = false;

    for (let i = 0; i < dirs.length; i++) {
      const dr = dirs[i][0];
      const dc = dirs[i][1];
      const mr = r + dr, mc = c + dc;
      const lr = r + dr * 2, lc = c + dc * 2;
      if (lr < 0 || lr > 7 || lc < 0 || lc > 7) continue;

      const midSq = (mr << 3) | mc;
      const landSq = (lr << 3) | lc;
      const midP = b[midSq];

      if (midP !== 0 && midP !== 99 && (midP > 0 ? 1 : -1) === -turn && b[landSq] === 0) {
        extended = true;
        b[midSq] = 99;
        path.push(landSq);
        caps.push(midSq);
        capPieces.push(midP);

        const crownsNow = !isKing && lr === promoRow;
        if (crownsNow) {
          outMoves.push({
            from: path[0],
            to: landSq,
            path: path.slice(),
            captures: caps.slice(),
            capPieces: capPieces.slice(),
            becameKing: true
          });
        } else {
          findJumpPaths(b, landSq, piece, turn, path, caps, capPieces, outMoves);
        }

        path.pop();
        caps.pop();
        capPieces.pop();
        b[midSq] = midP;
      }
    }

    if (!extended && caps.length > 0) {
      outMoves.push({
        from: path[0],
        to: sq,
        path: path.slice(),
        captures: caps.slice(),
        capPieces: capPieces.slice(),
        becameKing: false
      });
    }
  }

  function generateLegalMoves(state, capturesOnly = false) {
    const b = state.board;
    const turn = state.turn;
    const moves = [];

    // 1. Mandatory Captures Check
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq];
      if (p === 0 || (p > 0 ? 1 : -1) !== turn) continue;
      b[sq] = 0;
      findJumpPaths(b, sq, p, turn, [sq], [], [], moves);
      b[sq] = p;
    }

    if (moves.length > 0 || capturesOnly) return moves;

    // 2. Quiet Diagonal Steps
    const promoRow = turn === 1 ? 0 : 7;
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq];
      if (p === 0 || (p > 0 ? 1 : -1) !== turn) continue;
      const isKing = p === RK || p === BK;
      const dirs = isKing ? ALL_DIRS : (turn === 1 ? P1_DIRS : P2_DIRS);
      const r = sq >> 3;
      const c = sq & 7;

      for (let i = 0; i < dirs.length; i++) {
        const nr = r + dirs[i][0];
        const nc = c + dirs[i][1];
        if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
        const to = (nr << 3) | nc;
        if (b[to] === 0) {
          moves.push({
            from: sq,
            to,
            path: [sq, to],
            captures: [],
            capPieces: [],
            becameKing: !isKing && nr === promoRow
          });
        }
      }
    }

    return moves;
  }

  function makeMove(state, move, undo) {
    const b = state.board;
    const from = move.from;
    const to = move.to;
    const piece = b[from];

    undo.piece = piece;
    undo.halfmove = state.halfmove;
    undo.hLo = state.hLo;
    undo.hHi = state.hHi;

    let lo = state.hLo;
    let hi = state.hHi;

    let zIdx = (piece + 2) * 64 + from;
    lo ^= zPieceLo[zIdx];
    hi ^= zPieceHi[zIdx];
    b[from] = 0;

    const caps = move.captures;
    const capPieces = move.capPieces;
    for (let i = 0; i < caps.length; i++) {
      const cSq = caps[i];
      const cp = capPieces[i];
      zIdx = (cp + 2) * 64 + cSq;
      lo ^= zPieceLo[zIdx];
      hi ^= zPieceHi[zIdx];
      b[cSq] = 0;
    }

    const placed = move.becameKing ? (state.turn * 2) : piece;
    b[to] = placed;
    zIdx = (placed + 2) * 64 + to;
    lo ^= zPieceLo[zIdx];
    hi ^= zPieceHi[zIdx];

    if (caps.length > 0 || piece === RM || piece === BM) state.halfmove = 0;
    else state.halfmove++;

    state.turn = -state.turn;
    lo ^= zSideLo;
    hi ^= zSideHi;
    state.hLo = lo >>> 0;
    state.hHi = hi >>> 0;
  }

  function unmakeMove(state, move, undo) {
    const b = state.board;
    state.turn = -state.turn;
    state.halfmove = undo.halfmove;
    state.hLo = undo.hLo;
    state.hHi = undo.hHi;

    b[move.to] = 0;
    const caps = move.captures;
    const capPieces = move.capPieces;
    for (let i = 0; i < caps.length; i++) {
      b[caps[i]] = capPieces[i];
    }
    b[move.from] = undo.piece;
  }

  function moveKey(m) {
    return m.from + '-' + m.to;
  }

  return {
    EMPTY, RM, RK, BM, BK,
    createInitialState, cloneState,
    generateLegalMoves, makeMove, unmakeMove,
    moveKey
  };
}

/* ============================================================================
2. GRANDMASTER MATH & PHYSICS CHECKERS AI WEB WORKER
   ============================================================================ */
function checkersWorkerMain() {
  const C = createCheckersCore();

  // Phase-Blended Piece-Square Tables (oriented for Red moving upward r: 7 -> 0)
  const MAN_PST = new Int16Array([
      0,  0,  0,  0,  0,  0,  0,  0,
     46, 52, 52, 56, 56, 52, 52, 46,
     30, 38, 42, 44, 44, 42, 38, 30,
     18, 28, 36, 40, 40, 36, 28, 18,
     12, 22, 32, 36, 36, 32, 22, 12,
      6, 16, 24, 28, 28, 24, 16,  6,
      2, 10, 14, 16, 16, 14, 10,  2,
     14, 24, 26, 28, 28, 26, 24, 14 // Back-rank defensive bridge anchor
  ]);

  const KING_PST = new Int16Array([
     -6,  0,  4,  4,  4,  4,  0, -10,
      0, 14, 18, 20, 20, 18, 14,   0,
      4, 18, 28, 32, 32, 28, 18,   4,
      4, 20, 32, 38, 38, 32, 20,   4,
      4, 20, 32, 38, 38, 32, 20,   4,
      4, 18, 28, 32, 32, 28, 18,   4,
      0, 14, 18, 20, 20, 18, 14,   0,
    -10,  0,  4,  4,  4,  4,  0,  -6
  ]);

  // Strong Black theoretical opening replies (1st move)
  const OPENING_BOOK = {
    '42-35': ['21-28', '19-26'],
    '44-35': ['19-26', '21-28'],
    '44-37': ['21-28', '19-28'],
    '40-33': ['19-26'],
    '42-33': ['19-26'],
    '46-37': ['21-28'],
    '46-39': ['21-28']
  };

  // Transposition Table (524,288 entries)
  const TT_SIZE = 1 << 19;
  const TT_MASK = TT_SIZE - 1;
  const ttKeyHi = new Uint32Array(TT_SIZE);
  const ttKeyLo = new Uint32Array(TT_SIZE);
  const ttBestMove = new Uint16Array(TT_SIZE); // (from << 6) | to
  const ttScore = new Int16Array(TT_SIZE);
  const ttDepth = new Int8Array(TT_SIZE);
  const ttFlag = new Uint8Array(TT_SIZE);
  const TT_EXACT = 1, TT_LOWER = 2, TT_UPPER = 3;

  const MAX_PLY = 64;
  const UNDO_STACK = Array.from({ length: MAX_PLY + 4 }, () => ({}));
  const KILLERS = new Uint16Array(MAX_PLY * 2);
  const HISTORY = new Int32Array(2 * 64 * 64);
  const HIST_MAX = 16384;

  // Logarithmic Late Move Reductions: R(d, m) = floor(0.77 + ln(d)*ln(m)/2.36)
  const LMR_TABLE = [];
  for (let d = 0; d < 64; d++) {
    LMR_TABLE[d] = new Uint8Array(64);
    for (let m = 0; m < 64; m++) {
      if (d > 0 && m > 0) {
        LMR_TABLE[d][m] = Math.floor(0.77 + (Math.log(d) * Math.log(m)) / 2.36);
      }
    }
  }

  let nodes = 0;
  let startTime = 0;
  let timeLimit = 3200;
  let stopSearch = false;
  let repHistory = new Map();

  // Reusable coordinate buffers for potential field calculations
  const redSq = new Uint8Array(12);
  const blkSq = new Uint8Array(12);
  const redKingSq = new Uint8Array(12);
  const blkKingSq = new Uint8Array(12);

  function evaluate(state) {
    const b = state.board;
    let mgR = 0, egR = 0, mgB = 0, egB = 0;
    let rCount = 0, bCount = 0;
    let rKCount = 0, bKCount = 0;
    let rBackRank = 0, bBackRank = 0;
    let rCenterMass = 0, bCenterMass = 0;

    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq];
      if (p === 0) continue;
      const r = sq >> 3;
      const c = sq & 7;

      if (p > 0) {
        redSq[rCount++] = sq;
        if (p === C.RM) {
          mgR += 100 + MAN_PST[sq];
          egR += 130 + MAN_PST[sq] * 1.15;
          if (r === 7) rBackRank++;
          // Topological diagonal support (cannot be captured from front if backed up)
          if (r < 7) {
            if (c > 0 && b[((r + 1) << 3) | (c - 1)] > 0) mgR += 9;
            if (c < 7 && b[((r + 1) << 3) | (c + 1)] > 0) mgR += 9;
          }
          // Unstoppable promotion potential near rank 1
          if (r === 1) { mgR += 32; egR += 48; }
        } else {
          redKingSq[rKCount++] = sq;
          mgR += 295 + KING_PST[sq];
          egR += 345 + KING_PST[sq] * 1.25;
        }
        rCenterMass += (3.5 - Math.abs(c - 3.5));
      } else {
        blkSq[bCount++] = sq;
        const flipSq = sq ^ 56;
        if (p === C.BM) {
          mgB += 100 + MAN_PST[flipSq];
          egB += 130 + MAN_PST[flipSq] * 1.15;
          if (r === 0) bBackRank++;
          if (r > 0) {
            if (c > 0 && b[((r - 1) << 3) | (c - 1)] < 0) mgB += 9;
            if (c < 7 && b[((r - 1) << 3) | (c + 1)] < 0) mgB += 9;
          }
          if (r === 6) { mgB += 32; egB += 48; }
        } else {
          blkKingSq[bKCount++] = sq;
          mgB += 295 + KING_PST[flipSq];
          egB += 345 + KING_PST[flipSq] * 1.25;
        }
        bCenterMass += (3.5 - Math.abs(c - 3.5));
      }
    }

    if (rCount === 0) return state.turn === 1 ? -29000 : 29000;
    if (bCount === 0) return state.turn === -1 ? -29000 : 29000;

    // Back-rank Golden Guard Bonus (protects against enemy crowning in opening/middlegame)
    if (rBackRank >= 3) mgR += 26;
    if (bBackRank >= 3) mgB += 26;

    // Center-of-Mass / Central Balance
    mgR += rCenterMass * 2.2;
    mgB += bCenterMass * 2.2;

    // Phase parameter phi in [0, 1]
    const totalPieces = rCount + bCount;
    const phi = Math.min(1, Math.max(0, (totalPieces - 6) / 18));
    let score = phi * (mgR - mgB) + (1 - phi) * (egR - egB);

    // Gravitational Potential Field Energy (Endgame King Pursuit & Confinement)
    // U = sum( K / (1 + d_chebyshev) ) draws winning Kings relentlessly toward enemy pieces
    if (phi < 0.55) {
      const egWeight = 1 - phi * 1.6;
      if (score > 80 && rKCount > 0) {
        let field = 0;
        for (let i = 0; i < rKCount; i++) {
          const kr = redKingSq[i] >> 3, kc = redKingSq[i] & 7;
          for (let j = 0; j < bCount; j++) {
            const er = blkSq[j] >> 3, ec = blkSq[j] & 7;
            const dInf = Math.max(Math.abs(kr - er), Math.abs(kc - ec));
            const dMan = Math.abs(kr - er) + Math.abs(kc - ec);
            field += 34 / (1 + dInf) + 1.8 * (14 - dMan);
          }
        }
        // Push enemy pieces away from safe double-corners (0,7 and 7,0)
        for (let j = 0; j < bCount; j++) {
          const er = blkSq[j] >> 3, ec = blkSq[j] & 7;
          const edgeDist = Math.min(er, 7 - er, ec, 7 - ec);
          field += (3 - edgeDist) * 4;
        }
        score += field * Math.max(0.2, egWeight);
      } else if (score < -80 && bKCount > 0) {
        let field = 0;
        for (let i = 0; i < bKCount; i++) {
          const kr = blkKingSq[i] >> 3, kc = blkKingSq[i] & 7;
          for (let j = 0; j < rCount; j++) {
            const er = redSq[j] >> 3, ec = redSq[j] & 7;
            const dInf = Math.max(Math.abs(kr - er), Math.abs(kc - ec));
            const dMan = Math.abs(kr - er) + Math.abs(kc - ec);
            field += 34 / (1 + dInf) + 1.8 * (14 - dMan);
          }
        }
        for (let j = 0; j < rCount; j++) {
          const er = redSq[j] >> 3, ec = redSq[j] & 7;
          const edgeDist = Math.min(er, 7 - er, ec, 7 - ec);
          field += (3 - edgeDist) * 4;
        }
        score -= field * Math.max(0.2, egWeight);
      }
    }

    // Trade-down bonus when ahead in material (encourages simplifying winning endgames)
    if (score > 140) score += (24 - totalPieces) * 8;
    else if (score < -140) score -= (24 - totalPieces) * 8;

    // Tempo bonus
    score += state.turn * 10;
    return Math.round(score * state.turn);
  }

  function updateHistory(colorIdx, from, to, bonus) {
    const idx = (colorIdx << 12) | (from << 6) | to;
    const clamped = Math.max(-400, Math.min(400, bonus));
    HISTORY[idx] += clamped - Math.trunc((HISTORY[idx] * Math.abs(clamped)) / HIST_MAX);
  }

  function orderMoves(moves, turn, ply, ttBestCode) {
    const colorIdx = turn === 1 ? 0 : 1;
    const k1 = KILLERS[ply * 2];
    const k2 = KILLERS[ply * 2 + 1];

    const scored = new Int32Array(moves.length);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const code = (m.from << 6) | m.to;
      if (code === ttBestCode) {
        scored[i] = 2000000;
      } else if (m.captures.length > 0) {
        let val = 1000000 + m.captures.length * 1000;
        for (let c = 0; c < m.capPieces.length; c++) {
          val += Math.abs(m.capPieces[c]) === 2 ? 400 : 150;
        }
        if (m.becameKing) val += 500;
        scored[i] = val;
      } else if (m.becameKing) {
        scored[i] = 900000;
      } else if (code === k1) {
        scored[i] = 800000;
      } else if (code === k2) {
        scored[i] = 750000;
      } else {
        scored[i] = HISTORY[(colorIdx << 12) | code];
      }
    }

    // Insertion sort (very fast for small Checkers branching factor)
    for (let i = 1; i < moves.length; i++) {
      const mv = moves[i];
      const sc = scored[i];
      let j = i - 1;
      while (j >= 0 && scored[j] < sc) {
        moves[j + 1] = moves[j];
        scored[j + 1] = scored[j];
        j--;
      }
      moves[j + 1] = mv;
      scored[j + 1] = sc;
    }
  }

  function qsearch(state, alpha, beta, ply) {
    nodes++;
    if ((nodes & 2047) === 0 && performance.now() - startTime >= timeLimit) {
      stopSearch = true;
      return 0;
    }
    if (ply >= MAX_PLY - 1) return evaluate(state);

    // In Checkers, captures are mandatory — resolve every forced capture chain!
    const caps = C.generateLegalMoves(state, true);
    if (caps.length === 0) {
      return evaluate(state);
    }

    orderMoves(caps, state.turn, ply, 0);
    const undo = UNDO_STACK[ply];
    let best = -32000;

    for (let i = 0; i < caps.length; i++) {
      const m = caps[i];
      C.makeMove(state, m, undo);
      const score = -qsearch(state, -beta, -alpha, ply + 1);
      C.unmakeMove(state, m, undo);

      if (stopSearch) return 0;
      if (score > best) best = score;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return best;
  }

  function search(state, depth, alpha, beta, ply) {
    if (ply >= MAX_PLY - 1) return evaluate(state);

    const isRoot = ply === 0;
    const isPV = (beta - alpha) > 1;

    if (!isRoot) {
      if (state.halfmove >= 80) return 0;
      const key = state.hHi * 4294967296 + state.hLo;
      if ((repHistory.get(key) || 0) >= 2) return 0;
    }

    if (depth <= 0) return qsearch(state, alpha, beta, ply);

    nodes++;
    if ((nodes & 2047) === 0 && performance.now() - startTime >= timeLimit) {
      stopSearch = true;
      return 0;
    }

    const ttIdx = state.hLo & TT_MASK;
    let ttBestCode = 0;
    if (ttKeyLo[ttIdx] === state.hLo && ttKeyHi[ttIdx] === state.hHi && ttFlag[ttIdx] !== 0) {
      ttBestCode = ttBestMove[ttIdx];
      if (!isPV && ttDepth[ttIdx] >= depth) {
        let s = ttScore[ttIdx];
        if (s > 27000) s -= ply;
        else if (s < -27000) s += ply;
        const fl = ttFlag[ttIdx];
        if (fl === TT_EXACT) return s;
        if (fl === TT_LOWER && s >= beta) return s;
        if (fl === TT_UPPER && s <= alpha) return s;
      }
    }

    const moves = C.generateLegalMoves(state, false);
    if (moves.length === 0) return -29000 + ply;

    // Forced-move extension (if only 1 legal move exists, extend search depth!)
    const isCapture = moves[0].captures.length > 0;
    let ext = 0;
    if (moves.length === 1 && ply < 24) ext = 1;

    // Reverse Futility Pruning on quiet non-PV nodes
    if (!isPV && !isCapture && depth <= 3 && Math.abs(beta) < 27000) {
      const staticEval = evaluate(state);
      if (staticEval - 95 * depth >= beta) return staticEval;
    }

    orderMoves(moves, state.turn, ply, ttBestCode);

    const origAlpha = alpha;
    const colorIdx = state.turn === 1 ? 0 : 1;
    const undo = UNDO_STACK[ply];
    let bestMoveCode = (moves[0].from << 6) | moves[0].to;
    let bestScore = -32000;

    const curKey = state.hHi * 4294967296 + state.hLo;
    repHistory.set(curKey, (repHistory.get(curKey) || 0) + 1);

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const code = (m.from << 6) | m.to;
      const isQuiet = m.captures.length === 0 && !m.becameKing;

      C.makeMove(state, m, undo);
      let score;
      const nextDepth = depth - 1 + ext;

      if (i === 0) {
        score = -search(state, nextDepth, -beta, -alpha, ply + 1);
      } else {
        let reduction = 0;
        if (depth >= 3 && i >= 3 && isQuiet) {
          reduction = LMR_TABLE[Math.min(63, depth)][Math.min(63, i)];
          if (isPV) reduction = Math.max(0, reduction - 1);
          reduction = Math.min(nextDepth - 1, reduction);
          if (reduction < 0) reduction = 0;
        }

        score = -search(state, nextDepth - reduction, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && reduction > 0) {
          score = -search(state, nextDepth, -alpha - 1, -alpha, ply + 1);
        }
        if (score > alpha && score < beta) {
          score = -search(state, nextDepth, -beta, -alpha, ply + 1);
        }
      }

      C.unmakeMove(state, m, undo);

      if (stopSearch) {
        repHistory.set(curKey, repHistory.get(curKey) - 1);
        return 0;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMoveCode = code;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (isQuiet) {
              if (KILLERS[ply * 2] !== code) {
                KILLERS[ply * 2 + 1] = KILLERS[ply * 2];
                KILLERS[ply * 2] = code;
              }
              updateHistory(colorIdx, m.from, m.to, depth * depth);
            }
            break;
          }
        }
      } else if (isQuiet) {
        updateHistory(colorIdx, m.from, m.to, -depth);
      }
    }

    repHistory.set(curKey, repHistory.get(curKey) - 1);

    let storeScore = bestScore;
    if (storeScore > 27000) storeScore += ply;
    else if (storeScore < -27000) storeScore -= ply;

    ttKeyLo[ttIdx] = state.hLo;
    ttKeyHi[ttIdx] = state.hHi;
    ttBestMove[ttIdx] = bestMoveCode;
    ttScore[ttIdx] = storeScore;
    ttDepth[ttIdx] = depth;
    ttFlag[ttIdx] = bestScore <= origAlpha ? TT_UPPER : (bestScore >= beta ? TT_LOWER : TT_EXACT);

    return bestScore;
  }

  function findBestMove(state, moveHistory, historyHashes) {
    const legalMoves = C.generateLegalMoves(state, false);
    if (legalMoves.length === 0) return null;
    if (legalMoves.length === 1) return legalMoves[0];

    // Check Opening Book on first Black response
    if (moveHistory.length === 1) {
      const choices = OPENING_BOOK[moveHistory[0]];
      if (choices) {
        const pick = choices[Math.floor(Math.random() * choices.length)];
        const found = legalMoves.find(m => C.moveKey(m) === pick);
        if (found) return found;
      }
    }

    repHistory = new Map();
    for (let i = 0; i < historyHashes.length; i++) {
      const k = historyHashes[i];
      repHistory.set(k, (repHistory.get(k) || 0) + 1);
    }
    KILLERS.fill(0);
    for (let i = 0; i < HISTORY.length; i++) HISTORY[i] >>= 1;

    nodes = 0;
    stopSearch = false;
    startTime = performance.now();
    const baseTime = 2600;
    timeLimit = baseTime;

    let bestMove = legalMoves[0];
    let bestScore = 0;
    const rootMoveScores = new Map();

    // Iterative Deepening + Aspiration Windows + Boltzmann-Gibbs Shannon Entropy Time Control
    for (let depth = 1; depth <= 18; depth++) {
      let delta = 40;
      let alpha = depth >= 4 ? bestScore - delta : -32000;
      let beta = depth >= 4 ? bestScore + delta : 32000;

      while (true) {
        let localBest = bestMove;
        let localScore = -32000;
        const undo = {};
        const scoredList = [];

        legalMoves.sort((a, b) => {
          if (a === bestMove) return -1;
          if (b === bestMove) return 1;
          return (rootMoveScores.get(b) || -99999) - (rootMoveScores.get(a) || -99999);
        });

        let a = alpha;
        for (let i = 0; i < legalMoves.length; i++) {
          const m = legalMoves[i];
          C.makeMove(state, m, undo);
          let s;
          if (i === 0) {
            s = -search(state, depth - 1, -beta, -a, 1);
          } else {
            s = -search(state, depth - 1, -a - 1, -a, 1);
            if (s > a && s < beta && !stopSearch) {
              s = -search(state, depth - 1, -beta, -a, 1);
            }
          }
          C.unmakeMove(state, m, undo);

          if (stopSearch) break;
          scoredList.push({ m, s });
          rootMoveScores.set(m, s);

          if (s > localScore) {
            localScore = s;
            localBest = m;
            if (s > a) a = s;
            if (a >= beta) break;
          }
        }

        if (stopSearch) break;

        if (localScore <= alpha) {
          delta = delta + (delta >> 1) + 25;
          alpha = Math.max(-32000, localScore - delta);
          continue;
        }
        if (localScore >= beta) {
          delta = delta + (delta >> 1) + 25;
          beta = Math.min(32000, localScore + delta);
          continue;
        }

        bestMove = localBest;
        bestScore = localScore;

        // Boltzmann-Gibbs & Shannon Entropy Adaptive Time Allocation
        if (scoredList.length > 1 && depth >= 5) {
          const T = 55;
          let maxS = -99999;
          for (const item of scoredList) if (item.s > maxS) maxS = item.s;
          let Z = 0;
          const weights = scoredList.map(item => {
            const w = Math.exp(Math.max(-30, (item.s - maxS) / T));
            Z += w;
            return w;
          });
          let H = 0;
          for (const w of weights) {
            const p = w / Z;
            if (p > 1e-9) H -= p * Math.log(p);
          }
          const normH = Math.min(1.0, H / Math.log(scoredList.length));
          timeLimit = Math.min(4400, baseTime * (1 + 0.55 * normH));
        }

        break;
      }

      if (stopSearch || Math.abs(bestScore) > 27000) break;
      if (performance.now() - startTime > timeLimit * 0.62) break;
    }

    return bestMove;
  }

  self.onmessage = function (e) {
    const { state, moveHistory, historyHashes, reqId } = e.data;
    state.board = new Int8Array(state.board);
    const move = findBestMove(state, moveHistory, historyHashes);
    self.postMessage({ move, reqId });
  };
}

/* ============================================================================
3. PROCEDURAL WEB AUDIO ENGINE
   ============================================================================ */
class SoundFX {
  constructor() { this.ctx = null; }
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }
  play(type) {
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.ctx.destination);

    if (type === 'move') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.exponentialRampToValueAtTime(75, t + 0.08);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.start(t); osc.stop(t + 0.09);
    } else if (type === 'capture') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.14);
      gain.gain.setValueAtTime(0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.start(t); osc.stop(t + 0.15);
    } else if (type === 'king') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.setValueAtTime(554.37, t + 0.08);
      osc.frequency.setValueAtTime(659.25, t + 0.16);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.start(t); osc.stop(t + 0.36);
    } else if (type === 'gameover') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.setValueAtTime(330, t + 0.15);
      osc.frequency.setValueAtTime(220, t + 0.3);
      gain.gain.setValueAtTime(0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.start(t); osc.stop(t + 0.55);
    }
  }
}

/* ============================================================================
4. 3D CHECKERS BOARD, SCULPTED PIECES, PHYSICS KINEMATICS & CONTROLLER
   ============================================================================ */
(function initApp() {
  const C = createCheckersCore();
  const sfx = new SoundFX();

  const workerBlob = new Blob(
    [createCheckersCore.toString() + '\n(' + checkersWorkerMain.toString() + ')();'],
    { type: 'application/javascript' }
  );
  const aiWorker = new Worker(URL.createObjectURL(workerBlob));

  // --- Game State ---
  let state = C.createInitialState();
  let gameMode = null; // 'ai' | 'pvp'
  const humanSide = 1; // Red plays first vs Computer
  let matchStarted = false;
  let aiThinking = false;
  let aiRequestId = 0;
  let gameOver = false;
  let isAnimatingTurn = false;
  let selectedSq = -1;
  let chainMoves = null; // Active multi-jump candidate paths for human
  let chainStep = 0;
  let legalMovesCache = C.generateLegalMoves(state, false);
  let lastMoveSquares = null;
  let moveHistory = [];
  let hashHistory = [state.hHi * 4294967296 + state.hLo];

  // --- Three.js Scene ---
  const container = document.getElementById('canvas-container');
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b0e14, 0.018);

  const camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 0.1, 100);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI / 2.08;
  controls.minDistance = 5.5;
  controls.maxDistance = 26;
  controls.target.set(0, 0.15, 0);

  function getResponsiveCameraPos(side) {
    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const scale = aspect < 1 ? (1 / Math.max(0.46, aspect * 0.94)) : 1;
    const y = Math.min(18.5, 9.0 * scale);
    const z = Math.min(18.5, 9.2 * scale) * (side === 1 ? 1 : -1);
    return new THREE.Vector3(0, y, z);
  }

  camera.position.copy(getResponsiveCameraPos(1));

  // Studio Lighting
  scene.add(new THREE.AmbientLight(0xdce6f7, 0.62));

  const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.18);
  keyLight.position.set(7, 15, 9);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 32;
  const d = 6.5;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7aa2f7, 0.48);
  rimLight.position.set(-8, 8, -9);
  scene.add(rimLight);

  // --- Procedural Wood Grain Materials ---
  function makeWoodTexture(baseHex, grainHex) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 65; i++) {
      ctx.beginPath();
      const y = Math.random() * 256;
      ctx.lineWidth = 1 + Math.random() * 2.4;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + (Math.random() - 0.5) * 14, 170, y + (Math.random() - 0.5) * 14, 256, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  const lightWoodMat = new THREE.MeshStandardMaterial({
    map: makeWoodTexture('#ebd8b7', '#c5a474'),
    roughness: 0.55,
    metalness: 0.04
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    map: makeWoodTexture('#553521', '#2c180b'),
    roughness: 0.58,
    metalness: 0.05
  });
  const frameMat = new THREE.MeshStandardMaterial({
    map: makeWoodTexture('#24150e', '#0d0704'),
    roughness: 0.42,
    metalness: 0.14
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.28,
    metalness: 0.86
  });

  // --- Build 3D Board ---
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);

  const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.40, 9.2), frameMat);
  frameMesh.position.y = -0.22;
  frameMesh.receiveShadow = true;
  boardGroup.add(frameMesh);

  const trimMesh = new THREE.Mesh(new THREE.BoxGeometry(8.18, 0.40, 8.18), goldTrimMat);
  trimMesh.position.y = -0.21;
  trimMesh.receiveShadow = true;
  boardGroup.add(trimMesh);

  const tableMesh = new THREE.Mesh(
    new THREE.CircleGeometry(19, 64),
    new THREE.MeshStandardMaterial({ color: 0x0d1119, roughness: 0.78, metalness: 0.18 })
  );
  tableMesh.rotation.x = -Math.PI / 2;
  tableMesh.position.y = -0.43;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  function sqToWorld(sq) {
    const r = sq >> 3, c = sq & 7;
    return new THREE.Vector3(c - 3.5, 0, r - 3.5);
  }

  const squareMeshes = [];
  const sqGeo = new THREE.BoxGeometry(0.99, 0.10, 0.99);
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3, c = sq & 7;
    const isLight = ((r + c) & 1) === 0;
    const mesh = new THREE.Mesh(sqGeo, isLight ? lightWoodMat : darkWoodMat);
    mesh.position.set(c - 3.5, -0.05, r - 3.5);
    mesh.receiveShadow = true;
    mesh.userData = { type: 'square', sq };
    boardGroup.add(mesh);
    squareMeshes[sq] = mesh;
  }

  function addCoordLabel(text, x, z) {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#d4af37';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 32, 34);
    const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, -0.016, z);
    boardGroup.add(plane);
  }
  for (let i = 0; i < 8; i++) {
    addCoordLabel('abcdefgh'[i], i - 3.5, 4.35);
    addCoordLabel('abcdefgh'[i], i - 3.5, -4.35);
    addCoordLabel(String(8 - i), -4.35, i - 3.5);
    addCoordLabel(String(8 - i), 4.35, i - 3.5);
  }

  // Highlights Layer
  const highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  function createRing(innerR, outerR, colorHex, opacity = 0.9) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(innerR, outerR, 32),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity, side: THREE.DoubleSide })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.014;
    return mesh;
  }

  function createTileOverlay(colorHex, opacity = 0.38) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.97, 0.97),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.008;
    return mesh;
  }

  // --- Sculpted 3D Checker Pieces & Crowned Kings ---
  const redPieceMat = new THREE.MeshStandardMaterial({
    color: 0xc92032,
    roughness: 0.24,
    metalness: 0.14
  });
  const blackPieceMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e28,
    roughness: 0.22,
    metalness: 0.34
  });

  const checkerDiscGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.38, 0.04),
    new THREE.Vector2(0.36, 0.09),
    new THREE.Vector2(0.38, 0.14),
    new THREE.Vector2(0.35, 0.19),
    new THREE.Vector2(0.28, 0.19),
    new THREE.Vector2(0.25, 0.155),
    new THREE.Vector2(0.0, 0.155)
  ], 36);

  function buildPieceMesh(pieceCode) {
    const isRed = pieceCode > 0;
    const isKing = Math.abs(pieceCode) === 2;
    const mat = isRed ? redPieceMat : blackPieceMat;
    const g = new THREE.Group();

    const addPart = (geo, m, y = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };

    // Base Disc
    addPart(checkerDiscGeo, mat, 0);
    const ring1 = addPart(new THREE.TorusGeometry(0.30, 0.015, 10, 32), goldTrimMat, 0.185);
    ring1.rotation.x = Math.PI / 2;

    // King: Double-stacked Disc + Sculpted 3D Golden Crown
    if (isKing) {
      addPart(checkerDiscGeo, mat, 0.19);
      const ring2 = addPart(new THREE.TorusGeometry(0.30, 0.016, 10, 32), goldTrimMat, 0.375);
      ring2.rotation.x = Math.PI / 2;

      // Crown Band
      addPart(new THREE.CylinderGeometry(0.18, 0.15, 0.09, 20, 1, true), goldTrimMat, 0.39);
      // 6 Crown Spires
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const spire = addPart(new THREE.ConeGeometry(0.042, 0.10, 8), goldTrimMat, 0.46);
        spire.position.x = Math.cos(ang) * 0.155;
        spire.position.z = Math.sin(ang) * 0.155;
      }
      // Center Jewel
      addPart(new THREE.SphereGeometry(0.055, 14, 14), goldTrimMat, 0.41);
    }

    g.userData = { type: 'piece', pieceCode };
    return g;
  }

  // --- Physics Kinematics & Camera Spring ---
  const pieceMeshes = new Array(64).fill(null);
  const activeKinematics = [];
  const flyingCaptures = [];
  const GRAVITY = 20.0;

  const camSpring = {
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    targetPos: new THREE.Vector3(),
    stiffness: 36.0
  };

  function animateCameraTo(targetVec) {
    camSpring.pos.copy(camera.position);
    camSpring.vel.set(0, 0, 0);
    camSpring.targetPos.copy(targetVec);
    camSpring.active = true;
  }

  function rebuildBoardMeshes() {
    for (let sq = 0; sq < 64; sq++) {
      if (pieceMeshes[sq]) {
        scene.remove(pieceMeshes[sq]);
        pieceMeshes[sq] = null;
      }
      const p = state.board[sq];
      if (p !== 0) {
        const mesh = buildPieceMesh(p);
        mesh.position.copy(sqToWorld(sq));
        mesh.userData.sq = sq;
        scene.add(mesh);
        pieceMeshes[sq] = mesh;
      }
    }
    activeKinematics.length = 0;
  }

  function launchCapturedPiece(mesh, impactDir) {
    const dir = impactDir.clone().normalize();
    flyingCaptures.push({
      mesh,
      vel: new THREE.Vector3(
        dir.x * (3.4 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.6,
        4.8 + Math.random() * 1.6,
        dir.z * (3.4 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.6
      ),
      omega: new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 14
      ),
      life: 0
    });
  }

  function upgradePieceToKingMesh(sq, turn) {
    if (pieceMeshes[sq]) scene.remove(pieceMeshes[sq]);
    const mesh = buildPieceMesh(turn * 2);
    mesh.position.copy(sqToWorld(sq));
    mesh.userData.sq = sq;
    scene.add(mesh);
    pieceMeshes[sq] = mesh;
    sfx.play('king');
  }

  // Animate a single hop (or quiet slide) with optional callback when landing finishes
  function animateSingleHop(fromSq, toSq, capSq, isJump, onComplete) {
    const mesh = pieceMeshes[fromSq];
    if (!mesh) {
      if (onComplete) onComplete();
      return;
    }

    const startPos = sqToWorld(fromSq);
    const endPos = sqToWorld(toSq);
    const impactDir = endPos.clone().sub(startPos);

    pieceMeshes[fromSq] = null;
    pieceMeshes[toSq] = mesh;
    mesh.userData.sq = toSq;

    const hMax = isJump ? 1.45 : 0.16;
    const v0y = Math.sqrt(2 * GRAVITY * hMax);
    const duration = isJump ? (2 * v0y) / GRAVITY : 0.28;

    activeKinematics.push({
      mesh,
      start: startPos,
      end: endPos,
      isParabolic: isJump,
      v0y,
      t: 0,
      duration,
      capSq,
      capLaunched: false,
      impactDir,
      settling: false,
      springY: 0,
      springVy: isJump ? -2.6 : -1.4,
      onComplete
    });
  }

  // Animate an entire multi-jump sequence (used by Computer AI or single-step human moves)
  function animateFullPath(move, movingTurn, onAllComplete) {
    isAnimatingTurn = true;
    let step = 0;

    function runNextStep() {
      const fromSq = move.path[step];
      const toSq = move.path[step + 1];
      const isJump = move.captures.length > 0;
      const capSq = isJump ? move.captures[step] : -1;

      if (!isJump) sfx.play('move');

      animateSingleHop(fromSq, toSq, capSq, isJump, () => {
        step++;
        if (step < move.path.length - 1) {
          runNextStep();
        } else {
          if (move.becameKing) upgradePieceToKingMesh(move.to, movingTurn);
          isAnimatingTurn = false;
          if (onAllComplete) onAllComplete();
        }
      });
    }

    runNextStep();
  }

  function renderHighlights() {
    while (highlightGroup.children.length) highlightGroup.remove(highlightGroup.children[0]);

    if (lastMoveSquares) {
      for (const sq of lastMoveSquares) {
        const ov = createTileOverlay(0xd4af37, 0.34);
        ov.position.copy(sqToWorld(sq)).setY(0.008);
        highlightGroup.add(ov);
      }
    }

    const isHumanTurn = matchStarted && !gameOver && !aiThinking && !isAnimatingTurn &&
      (gameMode === 'pvp' || state.turn === humanSide);

    // Subtle mandatory capture indicator on pieces that MUST jump
    if (isHumanTurn && !chainMoves && legalMovesCache.length > 0 && legalMovesCache[0].captures.length > 0) {
      const jumpSources = new Set(legalMovesCache.map(m => m.from));
      for (const sq of jumpSources) {
        if (sq === selectedSq) continue;
        const pulseRing = createRing(0.38, 0.45, 0xf59e0b, 0.85);
        pulseRing.position.copy(sqToWorld(sq)).setY(0.013);
        highlightGroup.add(pulseRing);
      }
    }

    if (selectedSq !== -1) {
      const sel = createTileOverlay(0x38bdf8, 0.48);
      sel.position.copy(sqToWorld(selectedSq)).setY(0.011);
      highlightGroup.add(sel);

      const targets = new Set();
      let isCap = false;

      if (chainMoves) {
        isCap = true;
        for (const m of chainMoves) targets.add(m.path[chainStep + 1]);
      } else {
        for (const m of legalMovesCache) {
          if (m.from === selectedSq) {
            targets.add(m.path[1]);
            if (m.captures.length > 0) isCap = true;
          }
        }
      }

      for (const to of targets) {
        const ring = isCap
          ? createRing(0.28, 0.42, 0xef4444, 0.94)
          : createRing(0.13, 0.24, 0x10b981, 0.92);
        ring.position.copy(sqToWorld(to)).setY(0.015);
        highlightGroup.add(ring);
      }
    }
  }

  // --- Pointer / Raycasting ---
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
    camSpring.active = false;
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 8) return;
    if (!matchStarted || gameOver || aiThinking || isAnimatingTurn) return;
    if (gameMode === 'ai' && state.turn !== humanSide) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    const pieceObjs = pieceMeshes.filter(Boolean);
    const hits = raycaster.intersectObjects([...pieceObjs, ...squareMeshes], true);
    if (!hits.length) return;

    let obj = hits[0].object;
    while (obj && obj.userData.sq === undefined && obj.parent) obj = obj.parent;
    const sq = obj ? obj.userData.sq : undefined;
    if (sq === undefined) return;

    handleSquareClick(sq);
  });

  function handleSquareClick(sq) {
    // 1. Mid-Multi-Jump Continuation (piece locked until chain completes)
    if (chainMoves) {
      const nextMatches = chainMoves.filter(m => m.path[chainStep + 1] === sq);
      if (nextMatches.length === 0) return;

      const chosen = nextMatches[0];
      const fromSq = chosen.path[chainStep];
      const capSq = chosen.captures[chainStep];
      const movingTurn = state.turn;

      isAnimatingTurn = true;
      animateSingleHop(fromSq, sq, capSq, true, () => {
        isAnimatingTurn = false;
        chainStep++;
        if (chainStep >= chosen.path.length - 1) {
          if (chosen.becameKing) upgradePieceToKingMesh(chosen.to, movingTurn);
          chainMoves = null;
          chainStep = 0;
          finalizeLogicalTurn(chosen);
        } else {
          chainMoves = nextMatches;
          selectedSq = sq;
          renderHighlights();
        }
      });
      return;
    }

    // 2. Execute Move or Start Multi-Jump Chain
    if (selectedSq !== -1) {
      const matching = legalMovesCache.filter(m => m.from === selectedSq && m.path[1] === sq);
      if (matching.length > 0) {
        if (matching[0].path.length === 2) {
          const move = matching[0];
          const movingTurn = state.turn;
          selectedSq = -1;
          renderHighlights();
          animateFullPath(move, movingTurn, () => finalizeLogicalTurn(move));
        } else {
          // Multi-jump: animate first hop and lock into chain
          const firstFrom = matching[0].path[0];
          const firstCap = matching[0].captures[0];
          isAnimatingTurn = true;
          animateSingleHop(firstFrom, sq, firstCap, true, () => {
            isAnimatingTurn = false;
            chainMoves = matching;
            chainStep = 1;
            selectedSq = sq;
            renderHighlights();
          });
        }
        return;
      }
    }

    // 3. Select Piece (only pieces with legal moves can be selected)
    const clickedPiece = state.board[sq];
    if (clickedPiece !== 0 && (clickedPiece > 0 ? 1 : -1) === state.turn) {
      const hasMove = legalMovesCache.some(m => m.from === sq);
      if (hasMove) {
        selectedSq = selectedSq === sq ? -1 : sq;
      } else {
        selectedSq = -1;
      }
    } else {
      selectedSq = -1;
    }
    renderHighlights();
  }

  function finalizeLogicalTurn(move) {
    const undo = {};
    C.makeMove(state, move, undo);

    lastMoveSquares = [move.from, move.to];
    selectedSq = -1;
    moveHistory.push(C.moveKey(move));
    hashHistory.push(state.hHi * 4294967296 + state.hLo);
    legalMovesCache = C.generateLegalMoves(state, false);

    updateTurnUI();
    renderHighlights();
    checkGameStatus();

    if (!gameOver) {
      if (gameMode === 'pvp') {
        animateCameraTo(getResponsiveCameraPos(state.turn));
      } else if (gameMode === 'ai' && state.turn !== humanSide) {
        requestAIMove();
      }
    }
  }

  function checkGameStatus() {
    const curKey = state.hHi * 4294967296 + state.hLo;
    let repCount = 0;
    for (const h of hashHistory) if (h === curKey) repCount++;

    let title = '', sub = '';
    if (legalMovesCache.length === 0) {
      const winner = state.turn === 1 ? 'Black' : 'Red';
      title = winner + ' Wins!';
      sub = (state.turn === 1 ? 'Red' : 'Black') + ' has no legal moves remaining.';
    } else if (state.halfmove >= 80) {
      title = 'Draw (40-Move Rule)';
      sub = '40 moves without capture or piece advancement.';
    } else if (repCount >= 3) {
      title = 'Draw (Repetition)';
      sub = 'Identical position repeated 3 times.';
    }

    if (title) {
      gameOver = true;
      sfx.play('gameover');
      document.getElementById('gameover-title').textContent = title;
      document.getElementById('gameover-sub').textContent = sub;
      document.getElementById('gameover-modal').classList.remove('hidden');
    }
  }

  function requestAIMove() {
    aiThinking = true;
    const reqId = ++aiRequestId;
    document.getElementById('thinking-pill').classList.remove('hidden');

    aiWorker.postMessage({
      state: C.cloneState(state),
      moveHistory: [...moveHistory],
      historyHashes: [...hashHistory],
      reqId
    });
  }

  aiWorker.onmessage = function (e) {
    const { move, reqId } = e.data;
    if (reqId !== aiRequestId) return;
    aiThinking = false;
    document.getElementById('thinking-pill').classList.add('hidden');
    if (move && !gameOver && gameMode === 'ai' && state.turn !== humanSide) {
      const movingTurn = state.turn;
      animateFullPath(move, movingTurn, () => finalizeLogicalTurn(move));
    }
  };

  function updateTurnUI() {
    const dot = document.getElementById('turn-dot');
    const txt = document.getElementById('turn-text');
    dot.className = 'turn-dot ' + (state.turn === 1 ? 'red' : 'black');

    const mustJump = legalMovesCache.length > 0 && legalMovesCache[0].captures.length > 0;
    const label = state.turn === 1 ? 'Red to Move' : (gameMode === 'ai' ? 'Black (AI) to Move' : 'Black to Move');
    txt.textContent = label + (mustJump ? ' — Jump Forced' : '');
  }

  function startMatch(mode) {
    gameMode = mode;
    matchStarted = true;
    document.getElementById('start-modal').classList.add('hidden');
    document.getElementById('top-controls').classList.remove('hidden');
    restartMatch();
  }

  function openModeSelector() {
    aiRequestId++;
    aiThinking = false;
    isAnimatingTurn = false;
    document.getElementById('thinking-pill').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('start-modal').classList.remove('hidden');
  }

  function restartMatch() {
    aiRequestId++;
    aiThinking = false;
    isAnimatingTurn = false;
    gameOver = false;
    selectedSq = -1;
    chainMoves = null;
    chainStep = 0;
    lastMoveSquares = null;
    state = C.createInitialState();
    legalMovesCache = C.generateLegalMoves(state, false);
    moveHistory = [];
    hashHistory = [state.hHi * 4294967296 + state.hLo];

    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('thinking-pill').classList.add('hidden');

    for (const f of flyingCaptures) scene.remove(f.mesh);
    flyingCaptures.length = 0;

    rebuildBoardMeshes();
    updateTurnUI();
    renderHighlights();
    animateCameraTo(getResponsiveCameraPos(1));
  }

  // --- UI Event Listeners ---
  document.querySelectorAll('.mode-btn[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => startMatch(btn.dataset.mode));
  });

  document.getElementById('btn-restart').addEventListener('click', restartMatch);
  document.getElementById('btn-rematch').addEventListener('click', restartMatch);
  document.getElementById('btn-mode').addEventListener('click', openModeSelector);
  document.getElementById('btn-gameover-mode').addEventListener('click', openModeSelector);

  window.addEventListener('resize', () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
    if (!camSpring.active) {
      const targetSide = gameMode === 'pvp' ? state.turn : 1;
      animateCameraTo(getResponsiveCameraPos(targetSide));
    }
  });

  // --- 60 FPS Physics & Render Loop ---
  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());

    // Critically Damped Camera Spring
    if (camSpring.active) {
      const k = camSpring.stiffness;
      const c = 2 * Math.sqrt(k);
      const disp = camSpring.pos.clone().sub(camSpring.targetPos);
      const acc = disp.multiplyScalar(-k).add(camSpring.vel.clone().multiplyScalar(-c));
      camSpring.vel.add(acc.multiplyScalar(dt));
      camSpring.pos.add(camSpring.vel.clone().multiplyScalar(dt));
      camera.position.copy(camSpring.pos);
      if (camSpring.pos.distanceTo(camSpring.targetPos) < 0.02 && camSpring.vel.length() < 0.02) {
        camera.position.copy(camSpring.targetPos);
        camSpring.active = false;
      }
    }

    // Piece Parabolic Jumps & Harmonic Landing Springs
    for (let i = activeKinematics.length - 1; i >= 0; i--) {
      const k = activeKinematics[i];
      if (!k.settling) {
        k.t += dt;
        const u = Math.min(1, k.t / k.duration);
        const s = u * u * (3 - 2 * u);
        k.mesh.position.x = k.start.x + (k.end.x - k.start.x) * s;
        k.mesh.position.z = k.start.z + (k.end.z - k.start.z) * s;

        if (k.isParabolic) {
          const ty = u * k.duration;
          k.mesh.position.y = Math.max(0, k.v0y * ty - 0.5 * GRAVITY * ty * ty);
          if (!k.capLaunched && k.capSq !== -1 && u >= 0.42) {
            k.capLaunched = true;
            if (pieceMeshes[k.capSq]) {
              launchCapturedPiece(pieceMeshes[k.capSq], k.impactDir);
              pieceMeshes[k.capSq] = null;
            }
            sfx.play('capture');
          }
        } else {
          k.mesh.position.y = Math.sin(u * Math.PI) * 0.14;
        }

        if (u >= 1) {
          k.mesh.position.set(k.end.x, 0, k.end.z);
          k.settling = true;
        }
      } else {
        const stiff = 280;
        const damp = 2 * Math.sqrt(stiff);
        const ay = -stiff * k.springY - damp * k.springVy;
        k.springVy += ay * dt;
        k.springY += k.springVy * dt;
        k.mesh.position.y = Math.max(0, -k.springY * 0.055);
        if (Math.abs(k.springY) < 0.002 && Math.abs(k.springVy) < 0.01) {
          k.mesh.position.y = 0;
          const doneCb = k.onComplete;
          activeKinematics.splice(i, 1);
          if (doneCb) doneCb();
        }
      }
    }

    // Selected Piece Hover Animation
    if (selectedSq !== -1 && pieceMeshes[selectedSq] && activeKinematics.length === 0) {
      pieceMeshes[selectedSq].position.y = 0.18 + Math.sin(performance.now() * 0.007) * 0.05;
    }

    // Rigid-Body Tumbling & Table Bounce for Captured Pieces
    for (let i = flyingCaptures.length - 1; i >= 0; i--) {
      const f = flyingCaptures[i];
      f.life += dt;
      f.vel.y -= GRAVITY * dt;
      f.mesh.position.addScaledVector(f.vel, dt);
      f.mesh.rotation.x += f.omega.x * dt;
      f.mesh.rotation.y += f.omega.y * dt;
      f.mesh.rotation.z += f.omega.z * dt;

      if (f.mesh.position.y < -0.4 && f.life > 0.35) {
        f.mesh.position.y = -0.4;
        f.vel.y *= -0.38;
        f.vel.x *= 0.72;
        f.vel.z *= 0.72;
        f.omega.multiplyScalar(0.68);
      }
      if (f.life > 1.7) {
        f.mesh.scale.multiplyScalar(0.88);
        if (f.mesh.scale.x < 0.05) {
          scene.remove(f.mesh);
          flyingCaptures.splice(i, 1);
        }
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  rebuildBoardMeshes();
  animate();
})();