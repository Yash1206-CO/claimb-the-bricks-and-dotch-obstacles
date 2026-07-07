import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, Dimensions, PanResponder, GestureResponderEvent, PanResponderGestureState, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// Engine Settings
const PLAYER_WIDTH = 30;
const PLAYER_HEIGHT = 50;
const BRICK_WIDTH = 130;
const BRICK_HEIGHT = 22;
const GRAVITY = 0.35;         
const FRICTION = 0.90;        
const SWIPE_THRESHOLD = 15;   

interface Brick {
  id: number;
  x: number;
  y: number;
  speedY: number;
  isTrap: boolean;
}

export default function CompleteGame() {
  const [gameStarted, setGameStarted] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);
  const [highScore, setHighScore] = useState<number>(0);
  const [gameOver, setGameOver] = useState<boolean>(false);

  // Position Vectors
  const [pX, setPX] = useState<number>(SCREEN_WIDTH / 2 - PLAYER_WIDTH / 2);
  const [pY, setPY] = useState<number>(SCREEN_HEIGHT / 2);
  const [bricks, setBricks] = useState<Brick[]>([]);

  // Engine State Tracking Refs
  const isPlayingRef = useRef<boolean>(false);
  const pos = useRef({ x: SCREEN_WIDTH / 2 - PLAYER_WIDTH / 2, y: SCREEN_HEIGHT / 2 });
  const vel = useRef({ x: 0, y: 0 });
  const loopRef = useRef<number | null>(null);
  const brickId = useRef<number>(0);
  
  const liveScoreRef = useRef<number>(0);
  const brickSpawnTimer = useRef<number>(0);
  const scoreTimer = useRef<number>(0);

  // Load High Score when app boots up
  useEffect(() => {
    loadHighScore();
    return () => { stopEngineLoop(); };
  }, []);

  const loadHighScore = async () => {
    try {
      const savedScore = await AsyncStorage.getItem('brick_high_score');
      if (savedScore !== null) {
        setHighScore(parseInt(savedScore, 10));
      }
    } catch (e) {
      console.log("Failed to load high score.");
    }
  };

  const saveHighScore = async (finalScore: number) => {
    try {
      const savedScore = await AsyncStorage.getItem('brick_high_score');
      const currentHigh = savedScore ? parseInt(savedScore, 10) : 0;
      if (finalScore > currentHigh) {
        setHighScore(finalScore);
        await AsyncStorage.setItem('brick_high_score', finalScore.toString());
      }
    } catch (e) {
      console.log("Failed to save high score.");
    }
  };

  // Completely kills the loop thread to free up system memory
  const stopEngineLoop = () => {
    if (loopRef.current !== null) {
      cancelAnimationFrame(loopRef.current);
      loopRef.current = null;
    }
  };

  // Starts or forcefully restarts the animation thread
  const startEngineLoop = () => {
    stopEngineLoop(); // Kill any lingering phantom threads first
    loopRef.current = requestAnimationFrame(engineUpdate);
  };

  const initGame = () => {
    // 1. Reset all variables back to day-one coordinates
    pos.current = { x: SCREEN_WIDTH / 2 - PLAYER_WIDTH / 2, y: SCREEN_HEIGHT / 2 };
    vel.current = { x: 0, y: 0 };
    brickSpawnTimer.current = 0;
    scoreTimer.current = 0;
    liveScoreRef.current = 0;
    brickId.current = 0;
    
    // 2. Clear state visuals
    setScore(0);
    setGameOver(false);
    setPX(pos.current.x);
    setPY(pos.current.y);

    // 3. Setup the reliable initial safety platform
    const startBrick: Brick = {
      id: 999,
      x: SCREEN_WIDTH / 2 - BRICK_WIDTH / 2,
      y: SCREEN_HEIGHT / 2 + 80,
      speedY: -1.0, 
      isTrap: false
    };
    setBricks([startBrick]);
    
    // 4. Force state to true and fire up the physical loop thread
    isPlayingRef.current = true;
    setGameStarted(true);
    startEngineLoop(); 
    
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleGameOver = () => {
    isPlayingRef.current = false;
    setGameOver(true);
    setGameStarted(false);
    stopEngineLoop(); // Kill loop immediately on death so it can restart cleanly later
    
    saveHighScore(liveScoreRef.current);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  };

  // --------------------------------------------------------
  // SWIPE ENGINE
  // --------------------------------------------------------
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderRelease: (e: GestureResponderEvent, gestureState: PanResponderGestureState) => {
        if (!isPlayingRef.current) return;

        const { dx, dy, vx, vy } = gestureState;

        if (Math.abs(dx) > Math.abs(dy)) {
          if (Math.abs(dx) > SWIPE_THRESHOLD) {
            const direction = dx > 0 ? 1 : -1;
            vel.current.x += direction * Math.min(12, Math.max(5, Math.abs(vx) * 8));
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        } else {
          if (dy < -SWIPE_THRESHOLD) {
            vel.current.y = -8.5; 
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          }
        }
      }
    })
  ).current;

  // --------------------------------------------------------
  // THE CORE ENGINE (Safely detached from direct state traps)
  // --------------------------------------------------------
  const engineUpdate = () => {
    if (!isPlayingRef.current) return;

    // 1. Horizontal drag physics
    vel.current.x *= FRICTION;
    pos.current.x += vel.current.x;

    if (pos.current.x < -PLAYER_WIDTH) pos.current.x = SCREEN_WIDTH;
    if (pos.current.x > SCREEN_WIDTH) pos.current.x = -PLAYER_WIDTH;

    // 2. Vertical gravity physics
    vel.current.y += GRAVITY;
    pos.current.y += vel.current.y;

    // Boundary crash check
    if (pos.current.y < 40 || pos.current.y > SCREEN_HEIGHT - 40) {
      handleGameOver();
      return;
    }

    // 3. Spawning System
    brickSpawnTimer.current += 1;
    if (brickSpawnTimer.current % 95 === 0) {
      brickId.current++;
      const spawnFromTop = Math.random() > 0.5;
      const speedY = spawnFromTop ? (0.8 + Math.random() * 0.8) : (-0.8 - Math.random() * 0.8);
      const spawnY = spawnFromTop ? -BRICK_HEIGHT : SCREEN_HEIGHT - 20;

      setBricks((prev) => [
        ...prev,
        {
          id: brickId.current,
          x: Math.random() * (SCREEN_WIDTH - BRICK_WIDTH),
          y: spawnY,
          speedY: speedY,
          isTrap: brickId.current % 4 === 0 
        }
      ]);
    }

    // 4. Moving bricks & collision snapping
    let hitTrap = false;

    setBricks((prevBricks) => {
      const updated: Brick[] = [];

      for (let b of prevBricks) {
        let nextY = b.y + b.speedY;

        if (nextY < -BRICK_HEIGHT || nextY > SCREEN_HEIGHT) continue;

        if (vel.current.y >= 0 &&
            pos.current.x + PLAYER_WIDTH > b.x &&
            pos.current.x < b.x + BRICK_WIDTH &&
            pos.current.y + PLAYER_HEIGHT >= b.y &&
            pos.current.y + PLAYER_HEIGHT <= b.y + 12) {
          
          if (b.isTrap) {
            hitTrap = true;
          } else {
            pos.current.y = b.y - PLAYER_HEIGHT;
            vel.current.y = b.speedY;
          }
        }
        updated.push({ ...b, y: nextY });
      }
      return updated;
    });

    if (hitTrap) {
      handleGameOver();
      return;
    }

    // Update screen graphics
    setPX(pos.current.x);
    setPY(pos.current.y);

    // Score Tracking
    scoreTimer.current += 1;
    if (scoreTimer.current % 60 === 0) {
      liveScoreRef.current += 1;
      setScore(liveScoreRef.current);
    }

    // Queue next screen frame frame loop recursively
    if (isPlayingRef.current) {
      loopRef.current = requestAnimationFrame(engineUpdate);
    }
  };

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      <View style={[styles.dangerBar, { top: 0 }]}><Text style={styles.dangerText}>CEILING HAZARD</Text></View>
      <View style={[styles.dangerBar, { bottom: 0 }]}><Text style={styles.dangerText}>CRITICAL DEPTH VOID</Text></View>

      <View style={styles.hud}>
        <Text style={styles.scoreValue}>{score}</Text>
        <Text style={styles.highScoreHudText}>BEST: {highScore}</Text>
      </View>

      {bricks.map((brick) => (
        <View
          key={brick.id}
          style={[
            styles.brick,
            { left: brick.x, top: brick.y },
            brick.isTrap ? styles.trapBrick : styles.normalBrick,
          ]}
        >
          {brick.isTrap && <View style={styles.spikeVisual} />}
        </View>
      ))}

      <View style={[styles.playerContainer, { left: pX, top: pY }]}>
        <View style={styles.stickmanHead} />
        <View style={styles.stickmanSpine} />
        <View style={styles.stickmanLeftArm} />
        <View style={styles.stickmanRightArm} />
        <View style={styles.stickmanLeftLeg} />
        <View style={styles.stickmanRightLeg} />
      </View>

      {(!gameStarted || gameOver) && (
        <View style={styles.overlayContainer}>
          <Text style={styles.menuTitle}>{gameOver ? "SIMULATION TERMINATED" : "GESTURE ENGINE ACTIVE"}</Text>
          
          <View style={styles.scoreBoard}>
            <Text style={styles.scoreBoardText}>SCORE: {score}</Text>
            <Text style={[styles.scoreBoardText, { color: '#ffaa00' }]}>HIGH RECORD: {highScore}</Text>
          </View>

          <TouchableOpacity style={styles.menuButton} onPress={initGame}>
            <Text style={styles.menuButtonText}>ENGAGE FIELD</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#03050a' },
  dangerBar: { position: 'absolute', width: '100%', height: 40, backgroundColor: '#1a0309', alignItems: 'center', justifyContent: 'center', zIndex: 5, borderColor: '#ff0044', borderWidth: 1 },
  dangerText: { color: '#ff0044', fontSize: 10, fontWeight: '700', letterSpacing: 3 },
  hud: { position: 'absolute', top: 60, width: '100%', alignItems: 'center', zIndex: 10 },
  scoreValue: { fontSize: 56, color: 'rgba(255,255,255,0.25)', fontWeight: '900' },
  highScoreHudText: { color: '#ffaa00', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, marginTop: -5 },
  playerContainer: { position: 'absolute', width: PLAYER_WIDTH, height: PLAYER_HEIGHT, alignItems: 'center' },
  stickmanHead: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#00ffff', backgroundColor: '#03050a' },
  stickmanSpine: { width: 2, height: 16, backgroundColor: '#00ffff' },
  stickmanLeftArm: { position: 'absolute', top: 18, left: 4, width: 10, height: 2, backgroundColor: '#00ffff', transform: [{ rotate: '-20deg' }] },
  stickmanRightArm: { position: 'absolute', top: 18, right: 4, width: 10, height: 2, backgroundColor: '#00ffff', transform: [{ rotate: '20deg' }] },
  stickmanLeftLeg: { position: 'absolute', bottom: 4, left: 6, width: 2, height: 14, backgroundColor: '#00ffff', transform: [{ rotate: '20deg' }] },
  stickmanRightLeg: { position: 'absolute', bottom: 4, right: 6, width: 2, height: 14, backgroundColor: '#00ffff', transform: [{ rotate: '-20deg' }] },
  brick: { position: 'absolute', width: BRICK_WIDTH, height: BRICK_HEIGHT, borderRadius: 6, borderWidth: 2 },
  normalBrick: { backgroundColor: '#061224', borderColor: '#00bfff' },
  trapBrick: { backgroundColor: '#1c050c', borderColor: '#ff0044' },
  spikeVisual: { width: '100%', height: 4, backgroundColor: '#ff0044', top: -6 },
  overlayContainer: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(3,5,10,0.96)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  menuTitle: { fontSize: 20, fontWeight: '900', color: '#00bfff', marginBottom: 5, letterSpacing: 2 },
  scoreBoard: { marginVertical: 20, alignItems: 'center' },
  scoreBoardText: { color: '#fff', fontSize: 16, fontWeight: 'bold', marginVertical: 4, letterSpacing: 1 },
  menuButton: { borderWidth: 2, borderColor: '#00bfff', paddingVertical: 14, paddingHorizontal: 35, borderRadius: 25 },
  menuButtonText: { color: '#00bfff', fontWeight: 'bold', letterSpacing: 2 }
});