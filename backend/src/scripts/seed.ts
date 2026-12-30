/** Creates plans and the Super Admin. `--demo` adds a sample menu for local evaluation (no sales are invented). */
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Cafe, Category, Product, Reward, Table, User, syncIndexes } from '../models/index.js';
import { hashPassword } from '../services/auth.js';
import { transaction } from '../services/orders.js';
import { createCafe, ensurePlatformDefaults } from '../services/platform.js';

await mongoose.connect(env.mongoUri);
await syncIndexes();
await ensurePlatformDefaults();

const email = process.env.SUPER_ADMIN_EMAIL?.toLowerCase();
const password = process.env.SUPER_ADMIN_PASSWORD;
if (email && password) {
  if (password.length < 12) throw new Error('SUPER_ADMIN_PASSWORD must be at least 12 characters');
  if (await User.exists({ email })) console.log(`Account ${email} already exists; left unchanged.`);
  else {
    await User.create({ role: 'SUPER_ADMIN', name: 'Platform Admin', email, passwordHash: await hashPassword(password) });
    console.log(`Super Admin created: ${email}`);
  }
} else console.log('Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD in .env to create the Super Admin.');

if (process.argv.includes('--demo')) {
  if (env.isProd) throw new Error('Demo data is not allowed in production');
  const demoEmail = 'owner@thecoffeehouse.test';
  const demoPassword = process.env.DEMO_OWNER_PASSWORD;
  if (!demoPassword || demoPassword.length < 8) throw new Error('Set DEMO_OWNER_PASSWORD (8+ characters) in .env');
  if (await User.exists({ email: demoEmail })) console.log('Demo cafe already exists.');
  else {
    const passwordHash = await hashPassword(demoPassword);
    const cafeId = await transaction(async (session) => {
      const [owner] = await User.create([{ role: 'CAFE_OWNER', name: 'Demo Owner', email: demoEmail, passwordHash }], { session });
      return (await createCafe({ name: 'The Coffee House', city: 'Nagpur', address: 'Dharampeth', ownerId: owner!._id }, session))._id;
    });
    await Cafe.updateOne({ _id: cafeId }, { coverUrl: '/images/cafe-interior.jpg', hours: '8 am to 11 pm, all days' });
    const menu: [string, [string, number, string][]][] = [
      ['Coffee', [['Espresso', 12000, 'espresso'], ['Cappuccino', 18000, 'cappuccino'], ['Cafe Latte', 19000, 'latte'], ['Flat White', 20000, 'flat-white']]],
      ['Cold', [['Cold Brew', 21000, 'cold-brew'], ['Iced Latte', 22000, 'iced-coffee']]],
      ['Bakery', [['Butter Croissant', 14000, 'croissant'], ['Chocolate Cake', 17000, 'cake']]],
    ];
    for (const [index, [name, items]] of menu.entries()) {
      const category = await Category.create({ cafeId, name, sortOrder: index });
      await Product.insertMany(
        items.map(([item, price, image]) => ({ cafeId, categoryId: category._id, name: item, price, imageUrl: `/images/${image}.jpg` })),
      );
    }
    await Table.insertMany([1, 2, 3, 4, 5, 6].map((n) => ({ cafeId, name: `T${n}`, capacity: n > 4 ? 6 : 4 })));
    await Reward.create({
      cafeId, title: 'A cappuccino on the house', description: 'One regular cappuccino, any day.',
      requiredStamps: 10, imageUrl: '/images/cappuccino.jpg',
    });
    console.log(`Demo cafe ready. Owner login: ${demoEmail} (password from DEMO_OWNER_PASSWORD). Loyalty page: /loyalty/the-coffee-house`);
  }
}
await mongoose.disconnect();
