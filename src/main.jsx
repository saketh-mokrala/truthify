import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, addDoc, updateDoc, limit } from 'firebase/firestore';
import { db, ensureSignedIn, firebaseReady } from './firebase';
import './style.css';

const truths = ['What is a skill you wish you had?','What is your funniest school or college memory?','Which fictional character would you invite to dinner?','What is a harmless secret talent you have?','If you could travel anywhere, where would you go?','What is one thing you are proud of?','What song always improves your mood?'];
const dares = ['Speak like a movie narrator for your next turn.','Invent a superhero name for the player before you.','Give a 20-second weather report about your room.','Make up a slogan for your favourite snack.','Describe your day using only three emojis.','Tell a joke without laughing.','Create a 10-second imaginary advertisement.'];
const code = () => Math.random().toString(36).slice(2,8).toUpperCase();
function App(){
 const [name,setName]=useState(''); const [roomInput,setRoomInput]=useState(''); const [room,setRoom]=useState(''); const [uid,setUid]=useState(''); const [players,setPlayers]=useState([]); const [msgs,setMsgs]=useState([]); const [prompt,setPrompt]=useState(null); const [chat,setChat]=useState(''); const [notice,setNotice]=useState(''); const [mode,setMode]=useState('both'); const [busy,setBusy]=useState(false); const [muted,setMuted]=useState(true);
 const me=players.find(p=>p.id===uid); const host=me?.isHost;
 useEffect(()=>{ensureSignedIn().then(u=>setUid(u.uid)).catch(e=>setNotice(e.message));},[]);
 useEffect(()=>{if(!room||!db)return; const unsubP=onSnapshot(collection(db,'rooms',room,'players'),s=>setPlayers(s.docs.map(d=>({id:d.id,...d.data()})))); const q=query(collection(db,'rooms',room,'messages'),orderBy('createdAt','asc'),limit(100)); const unsubM=onSnapshot(q,s=>setMsgs(s.docs.map(d=>({id:d.id,...d.data()})))); return()=>{unsubP();unsubM();};},[room]);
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
      maxPlayers: 13
    });

    await setDoc(doc(db, 'rooms', c, 'players', uid), {
      uid: uid,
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

    if (!roomSnap.exists()) {
      throw new Error('Room not found. Check the code.');
    }

    const playersRef = collection(db, 'rooms', c, 'players');
    const playersSnap = await getDocs(playersRef);

    const playerRef = doc(db, 'rooms', c, 'players', uid);
    const alreadyJoined = playersSnap.docs.some(d => d.id === uid);

    if (!alreadyJoined && playersSnap.size >= 13) {
      throw new Error('This room already has 13 players.');
    }

    await setDoc(playerRef, {
      uid: uid,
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
}
 async function start(){await updateDoc(doc(db,'rooms',room),{status:'playing'});}
 async function choose(type){if(type==='truth'&&mode==='dare'||type==='dare'&&mode==='truth')return;const arr=type==='truth'?truths:dares;setPrompt({type,text:arr[Math.floor(Math.random()*arr.length)]});}
 async function finish(pass=false){if(!prompt)return;try{const r=doc(db,'rooms',room);await runTransaction(db,async tx=>{const snap=await tx.get(r);const data=snap.data();const next=(data.turnIndex+1)%Math.max(players.length,1);tx.update(r,{turnIndex:next,round:data.round+(next===0?1:0)});if(!pass&&players[data.turnIndex]?.id===uid){const meRef=doc(db,'rooms',room,'players',uid);const ps=await tx.get(meRef);if(ps.exists())tx.update(meRef,{score:(ps.data().score||0)+10});}});setPrompt(null);}catch(e){setNotice(e.message)}}
 async function send(e){e.preventDefault();if(!chat.trim())return;try{await addDoc(collection(db,'rooms',room,'messages'),{uid,name:me?.name||name,text:chat.trim().slice(0,300),createdAt:serverTimestamp()});setChat('')}catch(e){setNotice(e.message)}}
 async function leave(){setRoom('');setPlayers([]);setMsgs([]);setPrompt(null)}
 const current=players.length?players[(players.findIndex(p=>p.id===uid)>=0?players.findIndex(p=>p.id===uid):0)]:null;
 return <main><header><div><div className="brand">TRUTH<span>IFY</span> ✦</div><small>THE ONLINE PARTY ROOM</small></div><span className="status">● {firebaseReady?'FIREBASE CONFIGURED':'SETUP REQUIRED'}</span></header>
 {!firebaseReady&&<div className="notice">Firebase connection details are not added yet. Follow <b>README.md</b> in this project to connect your Firebase web app.</div>}
 {notice&&<div className="notice" onClick={()=>setNotice('')}>{notice} <span className="dismiss">×</span></div>}
 {!room?<section className="welcome"><div className="hero"><div className="emoji">🎲 ✨ 🎉</div><h1>YOUR FRIENDS.<br/>YOUR PARTY.</h1><p>One room. Up to 13 players. Endless fun.</p></div><div className="panel"><h2>🚀 Create a party</h2><input placeholder="Your nickname" value={name} onChange={e=>setName(e.target.value)} maxLength="20"/><div className="row"><button className="primary" disabled={!firebaseReady||busy||!uid} onClick={createRoom}>{busy?'PLEASE WAIT…':'CREATE ROOM'}</button></div></div><div className="panel"><h2>🔑 Join your friends</h2><input placeholder="Room code" value={roomInput} onChange={e=>setRoomInput(e.target.value.toUpperCase())} maxLength="6"/><button className="secondary full" disabled={!firebaseReady||busy||!uid} onClick={joinRoom}>JOIN ROOM</button></div></section>:<section className="game"><div className="roomhead panel"><div><small>ROOM CODE</small><h1>{room}</h1></div><button className="secondary" onClick={()=>navigator.clipboard?.writeText(room)}>COPY INVITE CODE</button></div><div className="columns"><div className="panel"><div className="sectionhead"><h2>👥 Players</h2><b>{players.length}/13</b></div>{players.map(p=><div className="player" key={p.id}><div className="avatar">{p.name[0]?.toUpperCase()}</div><b>{p.name} {p.id===uid?'(you)':''} {p.isHost?'★':''}</b><span>{p.score||0} pts</span></div>)}{host&&<><h3>Game mode</h3><select value={mode} onChange={e=>setMode(e.target.value)}><option value="both">Truth & Dare</option><option value="truth">Truth only</option><option value="dare">Dare only</option></select><button className="primary full" onClick={start}>START GAME</button></>}</div><div className="panel"><div className="sectionhead"><h2>🎮 Game</h2><span className="tag">{players.length} PLAYERS</span></div><p className="muted">The room host starts the game. Choose a challenge when it's your turn.</p><div className="choices"><button onClick={()=>choose('truth')}>💬<b>TRUTH</b></button><button onClick={()=>choose('dare')}>⚡<b>DARE</b></button></div>{prompt&&<div className="prompt"><small>{prompt.type.toUpperCase()}</small><h2>{prompt.text}</h2><p>It's always okay to pass.</p><div className="row"><button className="secondary" onClick={()=>finish(true)}>PASS</button><button className="primary" onClick={()=>finish(false)}>DONE +10</button></div></div>}<div className="notice">Voice chat: the room is ready for voice integration, but group voice is not enabled in this starter build. A voice provider and credentials are needed before friends can speak live.</div></div></div><div className="panel chat"><h2>💬 Live room chat</h2><div className="messages">{msgs.map(m=><div className="message" key={m.id}><b>{m.name||'Player'}</b><p>{m.text}</p></div>)}</div><form onSubmit={send}><input placeholder="Write a message…" value={chat} onChange={e=>setChat(e.target.value)} maxLength="300"/><button className="primary">SEND</button></form></div><button className="secondary full" onClick={leave}>LEAVE ROOM</button></section>}
 <footer>TRUTHIFY · PLAY KIND · PASS ANY CHALLENGE</footer></main>
}

createRoot(document.getElementById('root')).render(<App/>);
