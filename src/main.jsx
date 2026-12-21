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
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState('both');
  const [busy, setBusy] = useState(false);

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

  async function selectPlayer1() {
    if (!host || gameRoom?.gamePhase !== 'waiting_player1') return;
    if (players.length < 2) {
      setNotice('At least 2 players are needed.');
      return;
    }
    try {
      const selected = players[Math.floor(Math.random() * players.length)];
      await updateDoc(doc(db, 'rooms', room), {
        player1Id: selected.id,
        player2Id: null,
        choice: null,
        challengeText: '',
        gamePhase: 'choose_type'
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

  async function selectPlayer2() {
    if (!host || gameRoom?.gamePhase !== 'waiting_player2') return;
    const candidates = players.filter(p => p.id !== gameRoom.player1Id);
    if (!candidates.length) {
      setNotice('No other player is available.');
      return;
    }
    try {
      const selected = candidates[Math.floor(Math.random() * candidates.length)];
      await updateDoc(doc(db, 'rooms', room), {
        player2Id: selected.id,
        gamePhase: 'submit_prompt'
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

    try {
      const roomRef = doc(db, 'rooms', room);

      await runTransaction(db, async tx => {
        const snap = await tx.get(roomRef);

        if (!snap.exists()) {
          throw new Error('Room not found.');
        }

        const data = snap.data();

        // Only the first valid response can score this round.
        if (data.gamePhase !== 'action' || data.player1Id !== uid) return;

        const scores = { ...(data.scores || {}) };

        if (pass) {
          // Every current player except Player 1 receives 5 points.
          players.forEach(p => {
            if (p.id !== data.player1Id) {
              scores[p.id] = (scores[p.id] || 0) + 5;
            }
          });
        } else {
          scores[data.player1Id] = (scores[data.player1Id] || 0) + 10;

          if (data.player2Id) {
            scores[data.player2Id] = (scores[data.player2Id] || 0) + 5;
          }
        }

        tx.update(roomRef, {
          scores,
          gamePhase: 'completed',
          roundResult: pass ? 'passed' : 'completed'
        });
      });
    } catch (e) {
      console.error('TRUTHIFY scoring error:', e);
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function skipRound() {
    if (!host || gameRoom?.status !== 'playing') return;

    const activePhases = [
      'waiting_player1',
      'choose_type',
      'waiting_player2',
      'submit_prompt',
      'action'
    ];

    try {
      const roomRef = doc(db, 'rooms', room);

      const skipped = await runTransaction(db, async tx => {
        const snap = await tx.get(roomRef);

        if (!snap.exists()) {
          throw new Error('Room not found.');
        }

        const data = snap.data();

        // Host may skip any active round, but never a completed round.
        if (
          data.hostId !== uid ||
          data.status !== 'playing' ||
          !activePhases.includes(data.gamePhase)
        ) {
          return false;
        }

        const scores = { ...(data.scores || {}) };

        // Award every player currently present in the latest player snapshot.
        players.forEach(p => {
          scores[p.id] = (scores[p.id] || 0) + 5;
        });

        tx.update(roomRef, {
          scores,
          gamePhase: 'completed',
          roundResult: 'skipped'
        });

        return true;
      });

      setNotice(
        skipped
          ? 'Round skipped! Everyone received 5 points.'
          : 'This round has already ended or cannot be skipped.'
      );
    } catch (e) {
      console.error('TRUTHIFY skip error:', e);
      setNotice(`${e.code || 'Error'}: ${e.message}`);
    }
  }

  async function nextRound() {
    if (!host || gameRoom?.gamePhase !== 'completed') return;
    try {
      await updateDoc(doc(db, 'rooms', room), {
        round: (gameRoom.round || 1) + 1,
        player1Id: null,
        player2Id: null,
        choice: null,
        challengeText: '',
        gamePhase: 'waiting_player1'
      });
    } catch (e) {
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

                  {/* Host-only skip button: visible at every active stage of a round. */}
                  {host && gameRoom?.status === 'playing' && (
                    <button className="secondary full" onClick={skipRound}>
                      ⏭ SKIP ROUND — EVERYONE +5
                    </button>
                  )}

                  <h3>Player 1</h3>
                  <div className="prompt">{player1?.name || 'Waiting for selection'}</div>

                  {host && phase === 'waiting_player1' && (
                    <button className="primary full" onClick={selectPlayer1}>🎲 SELECT PLAYER 1</button>
                  )}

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

                  {host && phase === 'waiting_player2' && (
                    <button className="primary full" onClick={selectPlayer2}>🎲 SELECT PLAYER 2</button>
                  )}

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
                        <div className="row">
                          <button className="secondary" onClick={() => completeRound(true)}>PASS</button>
                          <button className="primary" onClick={() => completeRound(false)}>DONE</button>
                        </div>
                      )}
                    </div>
                  )}

                  {phase === 'completed' && (
                    <>
                      <h2>🎉 ROUND COMPLETED!</h2>
                      <p>
                        {gameRoom.roundResult === 'skipped'
                          ? 'Host skipped the round. Everyone received 5 points!'
                          : gameRoom.roundResult === 'passed'
                            ? 'Player 1 passed. Eligible players received 5 points.'
                            : 'Challenge completed. Player 1 received 10 points and Player 2 received 5.'}
                      </p>
                      <p>Ready for another round?</p>
                      {host ? (
                        <button className="primary full" onClick={nextRound}>NEXT ROUND 🎲</button>
                      ) : <p className="muted">Waiting for the host to start the next round.</p>}
                    </>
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
