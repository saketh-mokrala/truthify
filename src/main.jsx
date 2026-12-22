import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  collection, doc, getDoc, getDocs, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, addDoc, updateDoc, limit, runTransaction
} from 'firebase/firestore';
import { db, ensureSignedIn, firebaseReady } from './firebase';
import './style.css';

const code = () => Math.random().toString(36).slice(2, 8).toUpperCase();

function App() {
  const [name, setName] = useState('');
  const [roomInput, setRoomInput] = useState('');
  const [room, setRoom] = useState('');
  const [uid, setUid] = useState('');
  const [players, setPlayers] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [gameRoom, setGameRoom] = useState(null);
  const [chat, setChat] = useState('');
  const [challengeDraft, setChallengeDraft] = useState('');
  const [responseDraft, setResponseDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState('both');
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const me = players.find(p => p.id === uid);
  const host = !!me?.isHost;

  useEffect(() => {
    ensureSignedIn()
      .then(u => setUid(u.uid))
      .catch(e => setNotice(e.message));
  }, []);

  useEffect(() => {
    if (!room || !db) return;

    const unsubP = onSnapshot(
      collection(db, 'rooms', room, 'players'),
      s => setPlayers(s.docs.map(d => ({ id: d.id, ...d.data() }))),
      e => setNotice(`Players: ${e.message}`)
    );

    const messagesQuery = query(
      collection(db, 'rooms', room, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );

    const unsubM = onSnapshot(
      messagesQuery,
      s => setMsgs(s.docs.map(d => ({ id: d.id, ...d.data() }))),
      e => setNotice(`Chat: ${e.message}`)
    );

    const unsubR = onSnapshot(
      doc(db, 'rooms', room),
      snap => setGameRoom(snap.exists() ? snap.data() : null),
      e => setNotice(`Game: ${e.message}`)
    );

    return () => {
      unsubP();
      unsubM();
      unsubR();
    };
  }, [room]);

  // The host device automatically selects the next player when a phase is ready.
  useEffect(() => {
    if (!host || !room || !gameRoom || players.length < 2) return;

    async function autoSelect() {
      const roomRef = doc(db, 'rooms', room);
      try {
        await runTransaction(db, async tx => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;
          const data = snap.data();
          if (data.gamePhase === 'waiting_player1') {
            const selected = players[Math.floor(Math.random() * players.length)];
            tx.update(roomRef, {
              player1Id: selected.id, player2Id: null, choice: null,
              challengeText: '', responseText: '', roundResult: null,
              gamePhase: 'choose_type'
            });
          } else if (data.gamePhase === 'waiting_player2') {
            const candidates = players.filter(p => p.id !== data.player1Id);
            if (!candidates.length) return;
            const selected = candidates[Math.floor(Math.random() * candidates.length)];
            tx.update(roomRef, { player2Id: selected.id, gamePhase: 'submit_prompt' });
          }
        });
      } catch (e) {
        console.error('TRUTHIFY automatic selection error:', e);
        setNotice(`${e.code || 'Error'}: ${e.message}`);
      }
    }

    if (gameRoom.gamePhase === 'waiting_player1' || gameRoom.gamePhase === 'waiting_player2') {
      autoSelect();
    }
  }, [host, room, gameRoom?.gamePhase, players]);

  // Strict shared timer: a phase can only advance once, and only after its
  // full duration has elapsed. Firestore rules also enforce the server time.
  useEffect(() => {
    if (!room || !gameRoom ||
        !['answer_countdown', 'reveal'].includes(gameRoom.gamePhase)) {
      return;
    }

    const phase = gameRoom.gamePhase;
    const startedAt = gameRoom.phaseStartedAt?.toMillis?.();
    if (!startedAt) return;

    const duration = phase === 'answer_countdown' ? 5000 : 10000;
    const wait = Math.max(0, startedAt + duration - Date.now() + 800);

    const timer = setTimeout(async () => {
      const roomRef = doc(db, 'rooms', room);

      try {
        await runTransaction(db, async tx => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;

          const data = snap.data();

          // Ignore stale timers from a previous phase or duplicate attempts.
          if (data.gamePhase !== phase) return;

          const currentStart = data.phaseStartedAt?.toMillis?.();
          if (!currentStart) return;

          const requiredTime = phase === 'answer_countdown' ? 5000 : 10000;

          // Do not attempt a transition until the full phase duration passes.
          if (Date.now() < currentStart + requiredTime) return;

          if (phase === 'answer_countdown') {
            tx.update(roomRef, {
              gamePhase: 'reveal',
              phaseStartedAt: serverTimestamp()
            });
          } else {
            tx.update(roomRef, {
              round: (data.round || 1) + 1,
              player1Id: null,
              player2Id: null,
              choice: null,
              challengeText: '',
              responseText: '',
              roundResult: null,
              phaseStartedAt: null,
              gamePhase: 'waiting_player1'
            });
          }
        });
      } catch (e) {
        console.error('TRUTHIFY countdown transition error:', e);
        setNotice(`${e.code || 'Error'}: ${e.message}`);
      }
    }, wait);

    return () => clearTimeout(timer);
  }, [room, gameRoom?.gamePhase, gameRoom?.phaseStartedAt]);

  async function createRoom() {
    if (!name.trim() || !uid) return;
    setBusy(true);
    try {
      const c = code();
      await setDoc(doc(db, 'rooms', c), {
        hostId: uid,
        createdAt: serverTimestamp(),
        status: 'lobby',
        turnIndex: 0,
        round: 1,
        mode,
        maxPlayers: 13,
        scores: { [uid]: 0 },
        gamePhase: 'lobby',
        player1Id: null,
        player2Id: null,
        choice: null,
        challengeText: ''
      });
      await setDoc(doc(db, 'rooms', c, 'players', uid), {
        uid,
        name: name.trim().slice(0, 20),
        isHost: true,
        score: 0,
        joinedAt: serverTimestamp()
      });
      setRoom(c);
      setNotice('Room created. Share the code with your friends.');
    } catch (e) {
      console.error('TRUTHIFY createRoom error:', e);
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  const joinRoom = async () => {
    if (!name.trim() || !roomInput.trim() || !uid) return;
    setBusy(true);
    const c = roomInput.trim().toUpperCase();
    try {
      const roomRef = doc(db, 'rooms', c);
      const roomSnap = await getDoc(roomRef);
      if (!roomSnap.exists()) throw new Error('Room not found. Check the code.');

      const playersRef = collection(db, 'rooms', c, 'players');
      const playersSnap = await getDocs(playersRef);
      const playerRef = doc(db, 'rooms', c, 'players', uid);
      const alreadyJoined = playersSnap.docs.some(d => d.id === uid);

      if (!alreadyJoined && playersSnap.size >= 13) {
        throw new Error('This room already has 13 players.');
      }

      await setDoc(playerRef, {
        uid,
        name: name.trim().slice(0, 20),
        isHost: false,
        score: 0,
        joinedAt: serverTimestamp()
      });
      setRoom(c);
      setNotice('You joined the room.');
    } catch (e) {
      console.error('TRUTHIFY joinRoom error:', e);
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  async function startGame() {
    if (!host || players.length < 2) {
      setNotice('At least 2 players are needed to start.');
      return;
    }
    try {
      await updateDoc(doc(db, 'rooms', room), {
        status: 'playing',
        mode,
        gamePhase: 'waiting_player1',
        round: 1,
        player1Id: null,
        player2Id: null,
        choice: null,
        challengeText: ''
      });
    } catch (e) {
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function choose(type) {
    if (uid !== gameRoom?.player1Id || gameRoom?.gamePhase !== 'choose_type') return;
    if (type === 'truth' && gameRoom?.mode === 'dare') return;
    if (type === 'dare' && gameRoom?.mode === 'truth') return;
    try {
      await updateDoc(doc(db, 'rooms', room), {
        choice: type,
        gamePhase: 'waiting_player2'
      });
    } catch (e) {
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function submitChallenge() {
    if (uid !== gameRoom?.player2Id || gameRoom?.gamePhase !== 'submit_prompt') return;
    const text = challengeDraft.trim().slice(0, 300);
    if (!text) return;
    try {
      await updateDoc(doc(db, 'rooms', room), {
        challengeText: text,
        gamePhase: 'action'
      });
      setChallengeDraft('');
    } catch (e) {
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function completeRound(pass = false) {
    if (uid !== gameRoom?.player1Id || gameRoom?.gamePhase !== 'action') return;
    const response = responseDraft.trim();
    if (!pass && !response) {
      setNotice('Please enter at least one character before pressing DONE.');
      return;
    }

    try {
      const roomRef = doc(db, 'rooms', room);
      await runTransaction(db, async tx => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) throw new Error('Room not found.');
        const data = snap.data();
        if (data.gamePhase !== 'action' || data.player1Id !== uid) return;
        const scores = { ...(data.scores || {}) };
        if (pass) {
          players.forEach(p => {
            if (p.id !== data.player1Id) scores[p.id] = (scores[p.id] || 0) + 5;
          });
        } else {
          scores[data.player1Id] = (scores[data.player1Id] || 0) + 10;
          if (data.player2Id) scores[data.player2Id] = (scores[data.player2Id] || 0) + 5;
        }
        tx.update(roomRef, {
          scores,
          responseText: pass ? 'Player 1 passed this round.' : response.slice(0, 500),
          roundResult: pass ? 'passed' : 'completed',
          gamePhase: 'answer_countdown',
          phaseStartedAt: serverTimestamp()
        });
      });
      setResponseDraft('');
    } catch (e) {
      console.error('TRUTHIFY response submission error:', e);
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function send(e) {
    e.preventDefault();
    if (!chat.trim() || !room) return;
    try {
      await addDoc(collection(db, 'rooms', room, 'messages'), {
        uid,
        name: me?.name || name,
        text: chat.trim().slice(0, 300),
        createdAt: serverTimestamp()
      });
      setChat('');
    } catch (e) {
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function leave() {
    setRoom('');
    setPlayers([]);
    setMsgs([]);
    setGameRoom(null);
    setChallengeDraft('');
  }

  useEffect(() => {
    if (!gameRoom || !['answer_countdown', 'reveal'].includes(gameRoom.gamePhase)) {
      setCountdown(0);
      return;
    }
    const startedAt = gameRoom.phaseStartedAt?.toMillis?.();
    if (!startedAt) return;
    const duration = gameRoom.gamePhase === 'answer_countdown' ? 5000 : 10000;
    const update = () => setCountdown(Math.max(0, Math.ceil((startedAt + duration - Date.now()) / 1000)));
    update();
    const interval = setInterval(update, 200);
    return () => clearInterval(interval);
  }, [gameRoom?.gamePhase, gameRoom?.phaseStartedAt]);

  const player1 = players.find(p => p.id === gameRoom?.player1Id);
  const player2 = players.find(p => p.id === gameRoom?.player2Id);
  const phase = gameRoom?.gamePhase;

  return (
    <main>
      <header>
        <div>
          <div className="brand">TRUTH<span>IFY</span> ✦</div>
          <small>THE ONLINE PARTY ROOM</small>
        </div>
        <span className="status">● {firebaseReady ? 'FIREBASE CONFIGURED' : 'SETUP REQUIRED'}</span>
      </header>

      {!firebaseReady && (
        <div className="notice">
          Firebase connection details are not added yet. Follow README.md in this project.
        </div>
      )}
      {notice && (
        <div className="notice" onClick={() => setNotice('')}>
          {notice} <span className="dismiss">×</span>
        </div>
      )}

      {!room ? (
        <section className="welcome">
          <div className="hero">
            <div className="emoji">🎲 ✨ 🎉</div>
            <h1>YOUR FRIENDS.<br />YOUR PARTY.</h1>
            <p>One room. Up to 13 players. Endless fun.</p>
          </div>
          <div className="panel">
            <h2>🚀 Create a party</h2>
            <input placeholder="Your nickname" value={name} onChange={e => setName(e.target.value)} maxLength="20" />
            <div className="row">
              <button className="primary" disabled={!firebaseReady || busy || !uid || !name.trim()} onClick={createRoom}>
                {busy ? 'PLEASE WAIT…' : 'CREATE ROOM'}
              </button>
            </div>
          </div>
          <div className="panel">
            <h2>🔑 Join your friends</h2>
            <input placeholder="Your nickname" value={name} onChange={e => setName(e.target.value)} maxLength="20" />
            <input placeholder="Room code" value={roomInput} onChange={e => setRoomInput(e.target.value.toUpperCase())} maxLength="6" />
            <button className="secondary full" disabled={!firebaseReady || busy || !uid || !name.trim() || !roomInput.trim()} onClick={joinRoom}>
              JOIN ROOM
            </button>
          </div>
        </section>
      ) : (
        <section className="game">
          <div className="roomhead panel">
            <div><small>ROOM CODE</small><h1>{room}</h1></div>
            <button className="secondary" onClick={() => navigator.clipboard?.writeText(room)}>COPY INVITE CODE</button>
          </div>

          <div className="columns">
            <div className="panel">
              <div className="sectionhead"><h2>👥 Players</h2><b>{players.length}/13</b></div>
              {players.map(p => (
                <div className="player" key={p.id}>
                  <div className="avatar">{p.name?.[0]?.toUpperCase()}</div>
                  <b>{p.name} {p.id === uid ? '(you)' : ''} {p.isHost ? '★' : ''}</b>
                  <span>{gameRoom?.scores?.[p.id] ?? p.score ?? 0} pts</span>
                </div>
              ))}
              {host && (
                <>
                  <h3>Game mode</h3>
                  <select value={mode} onChange={e => setMode(e.target.value)}>
                    <option value="both">Truth & Dare</option>
                    <option value="truth">Truth only</option>
                    <option value="dare">Dare only</option>
                  </select>
                  {gameRoom?.status !== 'playing' && (
                    <button className="primary full" onClick={startGame}>START GAME</button>
                  )}
                </>
              )}
            </div>

            <div className="panel">
              <div className="sectionhead">
                <h2>🎮 TRUTHIFY ARENA</h2>
                <span className="tag">ROUND {gameRoom?.round || 1}</span>
              </div>

              {gameRoom?.status !== 'playing' ? (
                <p className="muted">Waiting for the host to start the game.</p>
              ) : (
                <>
                  <p className="muted">Everyone sees the same round and player selections.</p>
                  <h3>Player 1</h3>
                  <div className="prompt">{player1?.name || 'Waiting for selection'}</div>

                  {phase === 'choose_type' && (
                    uid === gameRoom.player1Id ? (
                      <>
                        <p>You are Player 1. Choose your challenge:</p>
                        <div className="choices">
                          {(gameRoom.mode !== 'dare') && <button onClick={() => choose('truth')}>💬<b>TRUTH</b></button>}
                          {(gameRoom.mode !== 'truth') && <button onClick={() => choose('dare')}>⚡<b>DARE</b></button>}
                        </div>
                      </>
                    ) : <p className="muted">Waiting for Player 1 to choose...</p>
                  )}

                  {gameRoom.choice && <h2>{gameRoom.choice === 'truth' ? '💬 TRUTH' : '⚡ DARE'}</h2>}

                  {gameRoom.player2Id && (
                    <>
                      <h3>Player 2</h3>
                      <div className="prompt">{player2?.name || 'Loading player...'}</div>
                    </>
                  )}

                  {phase === 'submit_prompt' && (
                    uid === gameRoom.player2Id ? (
                      <>
                        <p>{gameRoom.choice === 'truth' ? 'Write a truth question for Player 1.' : 'Write a safe dare for Player 1.'}</p>
                        <input
                          placeholder="Enter your question or dare..."
                          value={challengeDraft}
                          onChange={e => setChallengeDraft(e.target.value)}
                          maxLength="300"
                        />
                        <button className="primary full" onClick={submitChallenge} disabled={!challengeDraft.trim()}>
                          SEND CHALLENGE
                        </button>
                      </>
                    ) : <p className="muted">Waiting for Player 2 to prepare the challenge...</p>
                  )}

                  {phase === 'action' && (
                    <div className="prompt">
                      <small>PLAYER 1'S CHALLENGE</small>
                      <h2>{gameRoom.challengeText}</h2>
                      <p>Participation is optional. Passing is always allowed.</p>
                      {uid === gameRoom.player1Id && (
                        <>
                          <textarea
                            placeholder="Type your response here..."
                            value={responseDraft}
                            onChange={e => setResponseDraft(e.target.value)}
                            maxLength={500}
                            rows={3}
                          />
                          <div className="row">
                            <button className="secondary" onClick={() => completeRound(true)}>PASS</button>
                            <button className="primary" onClick={() => completeRound(false)} disabled={!responseDraft.trim()}>DONE</button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {phase === 'answer_countdown' && (
                    <div className="prompt">
                      <h2>⏳ GET READY...</h2>
                      <p>The response will be revealed in <strong>{countdown}</strong> seconds.</p>
                    </div>
                  )}

                  {phase === 'reveal' && (
                    <div className="prompt">
                      <h2>🎉 RESPONSE REVEAL</h2>
                      <p>{gameRoom.responseText}</p>
                      <small>The next round starts in {countdown} seconds.</small>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="panel chat">
            <h2>💬 Live room chat</h2>
            <div className="messages">
              {msgs.map(m => (
                <div className="message" key={m.id}>
                  <b>{m.name || 'Player'}</b><p>{m.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={send}>
              <input placeholder="Write a message…" value={chat} onChange={e => setChat(e.target.value)} maxLength="300" />
              <button className="primary" type="submit">SEND</button>
            </form>
          </div>
          <button className="secondary full" onClick={leave}>LEAVE ROOM</button>
        </section>
      )}
      <footer>TRUTHIFY · PLAY KIND · PASS ANY CHALLENGE</footer>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
