import { Router } from 'express';
import { db } from '../utils/dbRepository.ts';
import { AuthRequest, protect } from '../middleware/auth.ts';
import { IMAGES } from '../config/seedData.ts';

const router = Router();

const CARE_GUIDES = [
  {
    id: 'guide-indoor-aroids',
    category: 'Indoor Plants',
    title: 'Tropical Aroids: Monstera, Philodendron & Light Balance',
    readTime: '5 min guide',
    image: IMAGES.indoorMonstera,
    watering: 'Every 7–10 days once top 2 inches dry',
    sunlight: 'Bright indirect morning or filtered eastern light',
    soil: 'Chunky bark, coco-coir, and perlite blend',
    fertilizer: 'Diluted organic liquid feed every 3–4 weeks in spring/summer',
    summary:
      'Learn how to encourage dramatic leaf fenestration, prevent root rot, and maintain lush glossy foliage year-round.',
    steps: [
      'Insert your finger 2 inches into the potting mix before watering; never water on a rigid calendar alone.',
      'Rotate your container 90 degrees weekly so stems grow upright toward natural light.',
      'Wipe dust from leaf surfaces monthly to maximize photosynthesis.',
    ],
  },
  {
    id: 'guide-flowering-peace-lily',
    category: 'Indoor Plants',
    title: 'Encouraging Continuous Blooms on Peace Lilies & Indoor Tropicals',
    readTime: '4 min guide',
    image: IMAGES.peaceLily,
    watering: 'Every 5–7 days; prefers evenly moist roots',
    sunlight: 'Low to medium diffused indoor daylight',
    soil: 'Humus-rich breathable loamy potting soil',
    fertilizer: 'Balanced potassium-rich botanical feed monthly',
    summary:
      'Keep white spathes upright and glossy green leaves thriving even in softer indoor light corners.',
    steps: [
      'Use filtered or rested tap water to prevent brown leaf tips from mineral buildup.',
      'Snip spent green-turning spathes cleanly at the base to redirect energy into fresh buds.',
      'Group humidity-loving plants near a pebble tray during winter heating seasons.',
    ],
  },
  {
    id: 'guide-succulents-sun',
    category: 'Succulents',
    title: 'Succulents & Aloe: The Soak-and-Dry Philosophy',
    readTime: '4 min guide',
    image: IMAGES.succulentsAloe,
    watering: 'Every 14–21 days when soil is completely dry',
    sunlight: '4–6 hours of bright direct or strong sill light',
    soil: '50% mineral pumice/sand + 50% porous cactus mix',
    fertilizer: 'Quarter-strength organic compost tea once in spring',
    summary:
      'Master porous terracotta potting and deep infrequent watering to keep rosettes compact and vibrant.',
    steps: [
      'Choose unglazed terracotta pots with drainage holes so excess moisture evaporates rapidly.',
      'Water around the rim directly onto the soil rather than into the rosette crown.',
      'Reduce watering by half during cool winter dormancy months.',
    ],
  },
  {
    id: 'guide-heirloom-seeds',
    category: 'Seed Starting',
    title: 'Beginner Guide: Germinating Heirloom Flower & Vegetable Seeds',
    readTime: '6 min guide',
    image: IMAGES.vegetableSeeds,
    watering: 'Mist gently daily to keep seed surface evenly damp',
    sunlight: 'Warmth (20–24°C) to sprout, then 6+ hours sun',
    soil: 'Fine screened coco-peat and vermiculite seed starter',
    fertilizer: 'Wait until the second set of true leaves emerges before feeding',
    summary:
      'From cold-stratifying lavender to transplanting heirloom tomato seedlings without transplant shock.',
    steps: [
      'Plant seeds no deeper than twice their diameter; tiny flower seeds like lavender simply press onto the surface.',
      'Cover trays with a breathable humidity dome until the first green cotyledons appear.',
      'Harden off outdoor seedlings over 5 mornings of dappled sun before permanent planting.',
    ],
  },
  {
    id: 'guide-seasonal-monsoon',
    category: 'Seasonal Care',
    title: 'Seasonal Care Almanac: Summer Heat vs. Monsoon Humidity',
    readTime: '5 min guide',
    image: IMAGES.outdoorFerns,
    watering: 'Adjust drainage & airflow by seasonal humidity',
    sunlight: 'Shade delicate ferns during peak afternoon UV',
    soil: 'Top-dress with neem-enriched compost before monsoon',
    fertilizer: 'Pause heavy feeding during extreme heatwaves',
    summary:
      'Prepare terrace ferns, olive trees, and potted edibles for shifting seasonal humidity and light angles.',
    steps: [
      'Elevate outdoor pots on clay feet during heavy rains so drainage holes never sit in standing water.',
      'Apply organic neem-cake top dressing monthly to naturally deter fungal gnats and soil pests.',
      'Prune leggy stems at the start of spring to stimulate dense branching.',
    ],
  },
];

router.get('/guides', (_req, res) => {
  res.json({ success: true, guides: CARE_GUIDES });
});

router.get('/my-garden', protect, async (req: AuthRequest, res) => {
  try {
    const [plants, reminders] = await Promise.all([
      db.listUserPlants(req.user!._id),
      db.listPlantReminders(req.user!._id),
    ]);
    res.json({ success: true, plants, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/my-garden', protect, async (req: AuthRequest, res) => {
  try {
    const {
      productId = '',
      nickname,
      species,
      image,
      location = 'Living Room',
      wateringIntervalDays = 7,
      fertilizingIntervalDays = 30,
      sunlight = 'Bright Indirect Light',
      notes = '',
    } = req.body;

    if (!nickname || !species) {
      return res.status(400).json({ success: false, message: 'Plant nickname and species are required.' });
    }

    const plant = await db.createUserPlant({
      userId: req.user!._id,
      productId,
      nickname: String(nickname).trim(),
      species: String(species).trim(),
      image: image || IMAGES.indoorMonstera,
      location,
      wateringIntervalDays: Math.max(1, Number(wateringIntervalDays)),
      fertilizingIntervalDays: Math.max(7, Number(fertilizingIntervalDays)),
      sunlight,
      notes,
      lastWateredAt: new Date().toISOString(),
    });

    // Automatically schedule next watering & fertilizing reminders
    const nextWaterDate = new Date(Date.now() + Number(wateringIntervalDays) * 86400000).toISOString();
    const nextFertDate = new Date(Date.now() + Number(fertilizingIntervalDays) * 86400000).toISOString();

    await Promise.all([
      db.createPlantReminder({
        userId: req.user!._id,
        userPlantId: String(plant._id),
        plantName: plant.nickname,
        taskType: 'Watering',
        frequencyDays: Math.max(1, Number(wateringIntervalDays)),
        dueDate: nextWaterDate,
        completed: false,
      }),
      db.createPlantReminder({
        userId: req.user!._id,
        userPlantId: String(plant._id),
        plantName: plant.nickname,
        taskType: 'Fertilizing',
        frequencyDays: Math.max(7, Number(fertilizingIntervalDays)),
        dueDate: nextFertDate,
        completed: false,
      }),
    ]);

    const [plants, reminders] = await Promise.all([
      db.listUserPlants(req.user!._id),
      db.listPlantReminders(req.user!._id),
    ]);

    res.status(201).json({ success: true, plant, plants, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.delete('/my-garden/:id', protect, async (req: AuthRequest, res) => {
  try {
    await db.deleteUserPlant(req.params.id, req.user!._id);
    const [plants, reminders] = await Promise.all([
      db.listUserPlants(req.user!._id),
      db.listPlantReminders(req.user!._id),
    ]);
    res.json({ success: true, plants, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/reminders', protect, async (req: AuthRequest, res) => {
  try {
    const { userPlantId, plantName, taskType = 'Watering', frequencyDays = 7, dueDate } = req.body;
    if (!plantName) {
      return res.status(400).json({ success: false, message: 'Plant name is required.' });
    }
    const reminder = await db.createPlantReminder({
      userId: req.user!._id,
      userPlantId: userPlantId || 'custom',
      plantName,
      taskType,
      frequencyDays: Math.max(1, Number(frequencyDays)),
      dueDate: dueDate || new Date().toISOString(),
      completed: false,
    });
    const reminders = await db.listPlantReminders(req.user!._id);
    res.status(201).json({ success: true, reminder, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.put('/reminders/:id/complete', protect, async (req: AuthRequest, res) => {
  try {
    const list = await db.listPlantReminders(req.user!._id);
    const target = list.find((r: any) => String(r._id) === req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Reminder not found.' });
    }
    await db.updatePlantReminder(req.params.id, req.user!._id, {
      completed: true,
      completedAt: new Date().toISOString(),
    });

    // Schedule the next recurring occurrence automatically
    const freq = Math.max(1, Number(target.frequencyDays) || 7);
    await db.createPlantReminder({
      userId: req.user!._id,
      userPlantId: target.userPlantId,
      plantName: target.plantName,
      taskType: target.taskType,
      frequencyDays: freq,
      dueDate: new Date(Date.now() + freq * 86400000).toISOString(),
      completed: false,
    });

    const reminders = await db.listPlantReminders(req.user!._id);
    res.json({ success: true, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.delete('/reminders/:id', protect, async (req: AuthRequest, res) => {
  try {
    await db.deletePlantReminder(req.params.id, req.user!._id);
    const reminders = await db.listPlantReminders(req.user!._id);
    res.json({ success: true, reminders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

export default router;
