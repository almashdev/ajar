import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carFacts, pickCars, tidyCars, type Car } from './pick.ts';

const car = (id: string, o: Partial<Car>): Car => ({ id, name: `${o.make} ${o.model}`, make: '', model: '', year: null, class: 'standard', seats: 5, transmission: null, fuel: 'gasoline', area: 'Toronto', daily_cad: 100, weekly_cad: null, monthly_cad: null, km_per_day: 200, photo: null, photo_alt: null, url: 'https://cars.example.test/cars/x', book_url: 'https://cars.example.test/cars/x', ...o });
const cars = [car('1', { make: 'Mercedes-Benz', model: 'A-Class', class: 'premium', daily_cad: 187 }), car('2', { make: 'Porsche', model: '911', class: 'exotic', daily_cad: 1100, body_style: 'Coupe' }), car('3', { make: 'Hyundai', model: 'Elantra', class: 'economy', daily_cad: 60 }), car('4', { make: 'Ford', model: 'F-150', class: 'standard', body_style: 'Truck' })];
const ids = (f: Parameters<typeof pickCars>[1]) => pickCars(cars, f).map((c) => c.id).join('');

test('a general word shows every car, a name shows that car, another thing shows none', () => {
  assert.equal(ids({ q: 'car rental Toronto' }), '1234');
  assert.equal(ids({ q: 'mercedes' }), '1');
  assert.equal(ids({ q: 'Porsche 911' }), '2');
  assert.equal(ids({ q: 'cheap car' }), '3');
  assert.equal(ids({ q: 'pickup' }), '4');
  assert.equal(ids({ q: 'party tent' }), '');
});
test('a picture given as a path gets its full address, and cars with their own photos come first', () => {
  const t = tidyCars([car('a', { photo: '/x/y.svg' }), car('b', { photo: 'https://cars.example.test/p.jpg' }), car('c', {})], 'https://cars.example.test');
  assert.deepEqual(t.map((c) => [c.id, c.photo]), [['b', 'https://cars.example.test/p.jpg'], ['a', 'https://cars.example.test/x/y.svg'], ['c', null]]);
});
test('class, price and order', () => {
  assert.equal(ids({ cls: 'exotic' }), '2');
  assert.equal(ids({ max: 150 }), '34');
  assert.equal(ids({ sort: 'low' }), '3412');
  assert.equal(carFacts(cars[1]!), '5 seats · Exotic · Toronto');
});
