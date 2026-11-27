// Seed script to populate default news event templates
const mongoose = require('mongoose');
require('dotenv').config();
const NewsTemplate = require('./Models/fortuneNewsEventsTemplateModel');
const dbConnect = require('./Config/dbConnect');

// Default system admin ID (or you can pass as env variable)
const SYSTEM_ADMIN_ID = process.env.SYSTEM_ADMIN_ID || '000000000000000000000001';

const templates = [
  {
    templateType: 'birthday',
    templateName: 'Birthday Celebration',
    templateDescription: 'Celebrate a special birthday with this template',
    contentTemplate: {
      greeting: 'Happy Birthday! ',
      mainText: 'We celebrate the birthday of {personName} on {dateOfBirth}',
      closing: 'Wishing you a wonderful day filled with joy and happiness!',
    },
    requiredFields: [
      { fieldName: 'personName', fieldType: 'text', placeholder: 'Full Name' },
      { fieldName: 'dateOfBirth', fieldType: 'date', placeholder: 'Date of Birth' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'wedding',
    templateName: 'Wedding Announcement',
    templateDescription: 'Announce a wedding with this elegant template',
    contentTemplate: {
      greeting: 'Congratulations! ',
      mainText: 'We celebrate the wedding of {coupleNames} on {weddingDate}',
      closing: 'Join us in celebrating the union of two souls!',
    },
    requiredFields: [
      { fieldName: 'coupleNames', fieldType: 'text', placeholder: 'Couple Names (e.g., John & Jane)' },
      { fieldName: 'weddingDate', fieldType: 'date', placeholder: 'Wedding Date' },
      { fieldName: 'venue', fieldType: 'text', placeholder: 'Venue (optional)' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'funeral',
    templateName: 'Funeral Announcement',
    templateDescription: 'Announce a funeral service with respect and compassion',
    contentTemplate: {
      greeting: 'In Loving Memory, ',
      mainText: 'We mourn the passing of {deceasedName} who left us on {dateOfDeath}',
      closing: 'May their soul rest in peace. Our deepest condolences to the family.',
    },
    requiredFields: [
      { fieldName: 'deceasedName', fieldType: 'text', placeholder: 'Full Name of Deceased' },
      { fieldName: 'dateOfDeath', fieldType: 'date', placeholder: 'Date of Passing' },
      { fieldName: 'funeralDate', fieldType: 'date', placeholder: 'Funeral Service Date' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'anniversary',
    templateName: 'Anniversary Celebration',
    templateDescription: 'Celebrate an important anniversary milestone',
    contentTemplate: {
      greeting: 'Happy Anniversary! ',
      mainText: 'We celebrate {years} years of {eventName} for {personName} on {anniversaryDate}',
      closing: 'Here\'s to many more years of cherished memories!',
    },
    requiredFields: [
      { fieldName: 'personName', fieldType: 'text', placeholder: 'Name/Names' },
      { fieldName: 'eventName', fieldType: 'text', placeholder: 'Type of Anniversary (e.g., Marriage, Service)' },
      { fieldName: 'years', fieldType: 'text', placeholder: 'Number of Years' },
      { fieldName: 'anniversaryDate', fieldType: 'date', placeholder: 'Anniversary Date' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'graduation',
    templateName: 'Graduation Ceremony',
    templateDescription: 'Celebrate a graduation achievement',
    contentTemplate: {
      greeting: 'Congratulations! ',
      mainText: '{personName} has successfully graduated from {institution} on {graduationDate}',
      closing: 'Wishing you success and prosperity in your future endeavors!',
    },
    requiredFields: [
      { fieldName: 'personName', fieldType: 'text', placeholder: 'Graduate\'s Name' },
      { fieldName: 'institution', fieldType: 'text', placeholder: 'School/University Name' },
      { fieldName: 'course', fieldType: 'text', placeholder: 'Course/Program (optional)' },
      { fieldName: 'graduationDate', fieldType: 'date', placeholder: 'Graduation Date' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'promotion',
    templateName: 'Job Promotion',
    templateDescription: 'Announce a professional promotion',
    contentTemplate: {
      greeting: 'Great News! ',
      mainText: '{personName} has been promoted to {newPosition} on {promotionDate}',
      closing: 'Congratulations on this well-deserved achievement!',
    },
    requiredFields: [
      { fieldName: 'personName', fieldType: 'text', placeholder: 'Employee Name' },
      { fieldName: 'newPosition', fieldType: 'text', placeholder: 'New Position Title' },
      { fieldName: 'promotionDate', fieldType: 'date', placeholder: 'Promotion Date' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'achievement',
    templateName: 'Achievement Recognition',
    templateDescription: 'Recognize an important personal or professional achievement',
    contentTemplate: {
      greeting: 'Excellent Achievement! ',
      mainText: 'We proudly recognize {personName} for {achievement} on {achievementDate}',
      closing: 'Your dedication and hard work are truly inspiring!',
    },
    requiredFields: [
      { fieldName: 'personName', fieldType: 'text', placeholder: 'Name' },
      { fieldName: 'achievement', fieldType: 'text', placeholder: 'Description of Achievement' },
      { fieldName: 'achievementDate', fieldType: 'date', placeholder: 'Achievement Date' },
    ],
    maxImages: 4,
    isActive: true,
  },
  {
    templateType: 'other',
    templateName: 'General Announcement',
    templateDescription: 'For any other special event or announcement',
    contentTemplate: {
      greeting: 'Announcement: ',
      mainText: '{customMessage}',
      closing: 'Thank you for your attention and support!',
    },
    requiredFields: [
      { fieldName: 'customMessage', fieldType: 'text', placeholder: 'Your announcement message' },
    ],
    maxImages: 4,
    isActive: true,
  },
];

async function seedTemplates() {
  try {
    await dbConnect();
    console.log('Connected to MongoDB');

    // Clear existing templates (optional)
    // await NewsTemplate.deleteMany({});
    // console.log('Cleared existing templates');

    // Insert templates
    const created = await NewsTemplate.insertMany(
      templates.map(t => ({ ...t, createdBy: SYSTEM_ADMIN_ID }))
    );

    console.log(`Successfully seeded ${created.length} news event templates`);
    console.log('Templates:');
    created.forEach(t => {
      console.log(`  - ${t.templateName} (${t.templateType})`);
    });

    process.exit(0);
  } catch (error) {
    console.error('Error seeding templates:', error.message);
    process.exit(1);
  }
}

seedTemplates();
