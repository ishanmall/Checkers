# ♟️ 3D Checkers

**3D Checkers** is an interactive browser-based board game that brings the classic strategy game of Checkers into a three-dimensional environment.

Built using JavaScript and Three.js, it combines a detailed 3D chessboard-style playing surface, animated game pieces, interactive camera controls and an advanced computer opponent powered by search algorithms.

Play against the computer or challenge another player in a local pass-and-play match.

## 🎮 Game Modes

### 🤖 Computer 1 vs 1
Challenge an advanced computer opponent featuring:
- Iterative deepening search.
- Alpha-beta pruning.
- Strategic board-position evaluation.
- Move ordering and tactical prioritisation.
- Transposition table for previously evaluated positions.
- Opening move knowledge.
- Endgame evaluation and king pursuit strategies.
- Search time management.

### 👥 Players 1 vs 1
- Local multiplayer on the same device.
- Two-player pass-and-play gameplay.
- Red and black playing pieces.
- Automatic turn switching.
- Interactive piece selection and movement.
- Animated moves and captures.

## ✨ Features

### 🏟️ 3D Board Environment
- Three-dimensional 8×8 Checkers board.
- Alternating light and dark playing squares.
- Detailed 3D playing pieces.
- Distinct red and black player pieces.
- Realistic lighting and shadow rendering.
- Perspective camera with adjustable viewing angles.
- Smooth camera transitions.
- Responsive camera positioning for different screen sizes.

### ♟️ Complete Checkers Gameplay
- Standard 8×8 board configuration.
- 12 playing pieces for each player.
- Diagonal movement mechanics.
- Mandatory capture rules.
- Multiple consecutive jumps.
- King promotion when a piece reaches the opposite end.
- Kings can move diagonally in both directions.
- Automatic legal-move generation.
- Turn-based gameplay.
- Automatic victory detection.

### ⚔️ Advanced Capture Mechanics
- Mandatory jumps when captures are available.
- Multi-jump capture sequences.
- Automatic removal of captured pieces.
- Capture-path validation.
- Visual indication of available moves.
- Highlighting of mandatory capture pieces.
- Animated capture sequences.
- Captured pieces physically launch, tumble and disappear from the board.

### 👑 King Promotion
- Automatic promotion when a regular piece reaches the opposite back rank.
- Dedicated king-piece visual upgrade.
- Expanded movement capabilities.
- King-aware move generation and AI evaluation.

### 🧠 Advanced Computer AI

The computer opponent uses a dedicated search engine designed to evaluate positions and select strategically strong moves.

**Search algorithms:**
- Iterative deepening.
- Alpha-beta pruning.
- Principal variation search.
- Aspiration windows.
- Quiescence search for forced capture sequences.
- Late Move Reductions (LMR).
- Transposition table.
- Killer move heuristic.
- History-based move ordering.

**Position evaluation:**
- Material advantage calculation.
- Piece-square tables.
- Separate middle-game and endgame evaluation.
- King positioning and mobility considerations.
- Centre-control evaluation.
- Back-rank defensive structure.
- Piece support and advancement bonuses.
- Endgame king pursuit.
- Tactical capture prioritisation.

**AI optimisation:**
- 64-bit Zobrist position hashing using two 32-bit values.
- Large transposition table with 524,288 entries.
- Reusable search and undo buffers.
- Opening move knowledge.
- Time-controlled search.
- Dedicated Web Worker execution to keep the interface responsive during computer calculations.

### 🎬 Animated Gameplay
- Smooth piece movement animations.
- Parabolic jumping animations during captures.
- Animated captured-piece trajectories.
- Landing and settling spring effects.
- Selected-piece hover animation.
- Last-move highlighting.
- Animated camera transitions.
- Visual feedback for legal movement destinations.

### 🏆 Match Management
- Live turn indicator.
- Red and black player identification.
- Computer thinking indicator.
- Restart match functionality.
- Change game mode during gameplay.
- Match-over notification.
- Automatic winner detection.
- Draw detection through the 40-move rule.
- Threefold repetition detection.

### 📱 Interactive Controls
- Mouse and pointer-based piece selection.
- Click-to-select and click-to-move gameplay.
- Touchscreen interaction.
- Three.js raycasting for accurate 3D object selection.
- Orbit camera controls.
- Responsive interface for different screen dimensions.

## 🕹️ How to Play

1. Launch the game.
2. Select **Computer 1 vs 1** or **Players 1 vs 1**.
3. Select one of your available pieces.
4. View the highlighted legal destinations.
5. Select a highlighted square to move.
6. Capture opponent pieces by jumping over them.
7. Complete mandatory multi-jump sequences when available.
8. Reach the opposite end of the board to promote a piece to a King.
9. Win by leaving your opponent without any legal moves.

## 🛠️ Technologies Used

| Technology | Purpose |
|---|---|
| HTML5 | Game structure and interface |
| CSS3 | Responsive UI and styling |
| JavaScript | Game logic and AI implementation |
| Three.js r128 | 3D rendering and scene management |
| WebGL | Hardware-accelerated graphics |
| Web Workers | Background AI computation |
| Blob API | Dynamic inline worker creation |
| Typed Arrays | Efficient board and search data structures |
| Zobrist Hashing | Position identification |
| OrbitControls | Interactive camera movement |
| Raycaster | 3D object selection |
| RequestAnimationFrame | Animation and rendering loop |

## 🚀 Run Locally

### Requirements
- Modern web browser.
- WebGL-compatible graphics support.
- Internet connection for loading the Three.js CDN libraries.

### Installation

Clone the repository:

```bash
git clone https://github.com/ishanmall/Checkers.git
```

Navigate to the project directory:

```bash
cd Checkers
```

Start a local development server:

```bash
npx serve public
```

Open the local URL provided by the server in your browser.

## 📂 Project Structure

```text
Checkers/
├── public/
│   ├── index.html
│   ├── app.js
│   └── style.css
├── .agents/
├── .firebaserc
├── firebase.json
├── .gitignore
├── skills-lock.json
└── README.md
```

## 🧩 Technical Highlights

### 1. Custom Checkers Engine

The game implements its own Checkers rules engine, including legal move generation, mandatory captures, multi-jump paths, king promotion and reversible move execution.

### 2. Search-Based AI Architecture

The computer opponent combines iterative deepening, alpha-beta pruning, move ordering, transposition caching and position evaluation to explore possible game outcomes.

### 3. Optimised Board Representation

The board uses a compact 64-square typed-array representation. Zobrist hashing provides efficient position identification for search caching and repetition tracking.

### 4. Background AI Processing

The AI executes inside a dynamically created Web Worker, separating intensive search calculations from the main rendering and interaction thread.

### 5. Interactive 3D Rendering

Three.js handles the board, playing pieces, lighting, shadows, camera movement and animated captures. Raycasting translates pointer interactions into selections on the 3D board.

### 6. Advanced Animation System

Piece movement combines smooth interpolation, parabolic capture jumps and spring-based settling. Captured pieces use independent rigid-body-style movement and rotational animation.

## 👨‍💻 Developer

**Developed by Ishan Mall**

- GitHub: https://github.com/ishanmall
- Repository: https://github.com/ishanmall/Checkers

---

*3D Checkers — Classic strategy gameplay combined with an advanced AI opponent and an interactive three-dimensional board.*
