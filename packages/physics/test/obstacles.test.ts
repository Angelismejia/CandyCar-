import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT, TRACKS } from '@candy-car/shared';
import { createBotBrain, driveBot, RaceSimulation, type RacerSetup } from '../src/index.js';

const racers: RacerSetup[] = Array.from({ length: 4 }, (_, i) => ({
  id: i === 0 ? 'player' : `bot-${i}`,
  name: i === 0 ? 'Player' : `Bot ${i}`,
  kind: i === 0 ? 'humano' : 'bot',
  characterId: ['candy', 'mandy', 'andy', 'caily'][i]!,
  kartColor: 0,
  difficulty: 'normal',
}));

describe('dynamic track obstacles', () => {
  it('pone obstáculos en los seis mundos, y todos se pueden esquivar', () => {
    // Antes solo tenía Reino de Caramelo: los otros cinco circuitos eran
    // vueltas limpias. Este test recorre los seis.
    for (const track of TRACKS) {
      const race = new RaceSimulation({ trackId: track.id, laps: 1, racers, seed: 71 });
      const obstaculos = race.trackObstacles;

      expect(obstaculos.length).toBeGreaterThanOrEqual(7);
      expect(obstaculos.map(({ id }) => id)).toEqual(
        obstaculos.map((_, i) => i + 1),
      );

      for (const o of obstaculos) {
        // Siempre queda hueco por el otro lado: un obstáculo puede obligar a
        // frenar, pero no a chocar.
        expect(Math.abs(o.lateral)).toBeLessThan(race.track.halfWidth - o.radius);
        expect(o.distance).toBeGreaterThanOrEqual(0);
        expect(o.distance).toBeLessThan(race.track.length);
      }

      // Y no se pisan entre ellos ni caen sobre una caja de objeto.
      const posiciones = obstaculos.map((o) => o.distance).sort((a, b) => a - b);
      for (let i = 1; i < posiciones.length; i++) {
        expect(posiciones[i]! - posiciones[i - 1]!).toBeGreaterThan(12);
      }
      for (const caja of track.itemBoxes) {
        const d = caja.t * race.track.length;
        for (const o of obstaculos) {
          expect(Math.abs(race.track.signedDistanceDelta(d, o.distance))).toBeGreaterThan(12);
        }
      }
    }
  });

  it('coloca lo mismo en cada partida: cliente y servidor montan el mismo trazado', () => {
    const a = new RaceSimulation({ trackId: 'volcan-rush', laps: 1, racers, seed: 1 });
    const b = new RaceSimulation({ trackId: 'volcan-rush', laps: 1, racers, seed: 999 });
    expect(a.trackObstacles.map((o) => [o.kind, Math.round(o.distance), Math.round(o.lateral)])).toEqual(
      b.trackObstacles.map((o) => [o.kind, Math.round(o.distance), Math.round(o.lateral)]),
    );
  });

  it('applies a caramel collision and lets AI racers continue through a race', () => {
    const race = new RaceSimulation({ trackId: 'candy-kingdom', laps: 1, racers, seed: 71, skipCountdown: true });
    const hazard = race.trackObstacles.find(({ kind }) => kind === 'caramel')!;
    const point = race.track.pointAt(hazard.distance - 0.2, hazard.lateral);
    const player = race.getRacer('player')!;
    player.sim.state.position.x = point.x;
    player.sim.state.position.y = point.y;
    player.sim.state.position.z = point.z;
    player.sim.state.speed = 5;
    player.sim.projection = race.track.project(point.x, point.z);
    race.raceTimeMs = 1000;
    race.fixedStep(1 / 60);
    expect(race.drainEvents()).toContainEqual(expect.objectContaining({ type: 'obstaculo-golpe', racerId: 'player' }));
    expect(player.sim.state.lowGripTime).toBeGreaterThan(0);

    for (let frame = 0; frame < 60 * 12; frame++) {
      race.setInput('player', { ...NEUTRAL_INPUT, throttle: 1 });
      race.fixedStep(1 / 60);
    }
    expect(race.racers.slice(1).every((bot) => bot.sim.projection.distance > 0)).toBe(true);
    expect(race.raceTimeMs).toBeGreaterThan(12_000);
  });

  it('steers an AI racer away from an active obstacle before contact', () => {
    const race = new RaceSimulation({ trackId: 'candy-kingdom', laps: 1, racers, seed: 19 });
    const hazard = race.trackObstacles[0]!;
    const bot = race.getRacer('bot-1')!;
    const distance = hazard.distance - 20;
    const point = race.track.pointAt(distance, hazard.lateral);
    bot.sim.state.position.x = point.x;
    bot.sim.state.position.y = point.y;
    bot.sim.state.position.z = point.z;
    bot.sim.projection = race.track.project(point.x, point.z);
    const tangent = race.track.sampleAtDistance(distance).tangent;
    bot.sim.state.yaw = Math.atan2(tangent.x, tangent.z);
    bot.sim.state.speed = 25;
    const brain = createBotBrain(333, 'normal');
    const context = { track: race.track, maxSpeed: bot.tuning.maxSpeed, neighbours: [], time: 2, dt: 1 / 60 };
    const steerWithHazard = driveBot(bot.sim, brain, {
      ...context,
      hazards: [{ distance: hazard.distance, lateral: hazard.lateral, radius: hazard.radius }],
    }).steer;
    const steerWithoutHazard = driveBot(bot.sim, brain, context).steer;
    expect(Math.abs(steerWithHazard - steerWithoutHazard)).toBeGreaterThan(0.05);
  });
});
