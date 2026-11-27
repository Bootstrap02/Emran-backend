const asyncHandler = require('express-async-handler');
const xlsx = require('xlsx');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');
const User = require('../Models/fortuneUsersModel');

// Generate random password if none provided
const generateRandomPassword = () =>
  Math.random().toString(36).slice(-10);

// const importEmranMembers = asyncHandler(async (req, res) => {
//   try {
//     const excelPath = path.join(__dirname, '../emranDatabase.xlsx');
//     console.log('Reading Excel from:', excelPath);

//     if (!fs.existsSync(excelPath)) {
//       throw new Error('Excel file not found!');
//     }

//     const workbook = xlsx.readFile(excelPath);
//     const sheetName = 'Form Responses 1';

//     if (!workbook.Sheets[sheetName]) {
//       throw new Error(`Sheet "${sheetName}" not found!`);
//     }

//     const sheet = workbook.Sheets[sheetName];
//     const data = xlsx.utils.sheet_to_json(sheet, {
//       defval: '',
//       raw: false,
//     });

//     console.log(`Found ${data.length} rows`);

//     // Allowed enums from schema
//     const allowedCompanies = ['MPN', 'EEPNL'];
//     const allowedLocations = [
//       'Lagos',
//       'QIT/Eket',
//       'Port Harcourt/Onne',
//       'Bonny',
//       'USA',
//       'Europe',
//       'Asia',
//     ];

//     const years = ['2022', '2023', '2024', '2025', '2026'];

//     const members = data
//       .map((row) => {
//         const plainPassword =
//           row.password?.trim() || generateRandomPassword();

//         const randomEmail = generateRandomPassword();

//         // Build dues map
//         const dues = new Map();
//         years.forEach((year) => {
//           dues.set(year, {
//             payment: true,
//             amount: Number(row[`dues_${year}`]) || 0,
//             dueDate: new Date(Number(year) + 1, 0, 31), // Jan 31 next year
//           });
//         });

//         return {
//           fullname: row.fullname?.trim() || 'Unknown',

//           email:
//             row.email?.trim().toLowerCase() ||
//             `${randomEmail}@gmail.com`,

//           phone: row.phone?.trim() || '0000000000',

//           address: row.address?.trim() || '',

//           nextOfKin: row.nextOfKin?.trim() || '',
//           nextOfKinPhone: row.nextOfKinPhone?.trim() || '',
//           nextOfKinEmail:
//             row.nextOfKinEmail?.trim()?.toLowerCase() || '',

//           beneficiary: row.beneficiary?.trim() || '',
//           beneficiaryPhone: row.beneficiaryPhone?.trim() || '',
//           beneficiaryEmail:
//             row.beneficiaryEmail?.trim()?.toLowerCase() || '',

//           companyAtRetirement: allowedCompanies.includes(
//             row.companyAtRetirement
//           )
//             ? row.companyAtRetirement
//             : undefined,

//           dateOfRetirement: row.retirementDate
//             ? new Date(row.retirementDate)
//             : null,

//           departmentOfRetirement:
//             row.departmentAtRetirement?.trim() || '',

//           locationOfRetirement: allowedLocations.includes(
//             row.locationAtRetirement
//           )
//             ? row.locationAtRetirement
//             : undefined,

//           password: plainPassword,

//           role: 'member',
//           signupApproved: true,
//           signupDisapproved: false,

//           registration: {
//             payment: true,
//             amount: Number(row.registrationFeePaid) || 0,
//             dueDate: null,
//           },

//           dues,
//         };
//       })
//       .filter((member) => member.email && member.fullname);

//     console.log(`Processed ${members.length} valid members`);

//     if (members.length === 0) {
//       return res.status(400).json({
//         success: false,
//         message: 'No valid members found.',
//       });
//     }

//     // ===============================
//     // DUPLICATE EMAIL CHECK (Excel)
//     // ===============================
//     const emailSet = new Set();
//     const duplicates = [];

//     members.forEach((member) => {
//       if (emailSet.has(member.email)) {
//         duplicates.push(member.email);
//       } else {
//         emailSet.add(member.email);
//       }
//     });

//     if (duplicates.length > 0) {
//       console.log('Duplicate emails found:', duplicates);
//       return res.status(400).json({
//         success: false,
//         message: 'Duplicate emails found in Excel file.',
//         duplicates,
//       });
//     }

//     // ===============================
//     // HASH PASSWORDS
//     // ===============================
//     const hashedMembers = await Promise.all(
//       members.map(async (member) => {
//         const salt = await bcrypt.genSalt(10);
//         const hashedPassword = await bcrypt.hash(
//           member.password,
//           salt
//         );
//         return { ...member, password: hashedPassword };
//       })
//     );

//     // ===============================
//     // INSERT INTO DATABASE
//     // ===============================
//     const created = await User.insertMany(hashedMembers, {
//       ordered: false,
//     });

//     // ===============================
//     // EXPORT CREDENTIALS CSV
//     // ===============================
//     const csvContent = members
//       .map((m) => `${m.email},${m.password}`)
//       .join('\n');

//     fs.writeFileSync(
//       'new-members-credentials.csv',
//       'email,password\n' + csvContent
//     );

//     res.status(201).json({
//       success: true,
//       message: `Successfully imported ${created.length} members.`,
//       note: 'Credentials saved to new-members-credentials.csv (secure it!)',
//     });
//   } catch (err) {
//     console.error('Import error:', err);
//     res.status(500).json({
//       success: false,
//       message: 'Import failed',
//       error: err.message,
//     });
//   }
// });


const generateRandomString = () => Math.random().toString(36).substring(2, 10);

const importEmranMembers = asyncHandler(async (req, res) => {
  try {
    const excelPath = path.join(__dirname, '../emranDatabase.xlsx');

    if (!fs.existsSync(excelPath)) {
      throw new Error('Excel file not found.');
    }

    const workbook = xlsx.readFile(excelPath);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    const data = xlsx.utils.sheet_to_json(sheet, {
      defval: '',
      raw: false,
    });

    if (!data.length) {
      return res.status(400).json({
        success: false,
        message: 'No data found in Excel sheet.',
      });
    }

    const today = new Date();

    // 1. Process Excel rows into member objects
    const members = data.map((row) => {
      const fullname = row.FullName?.trim() || row.fullname?.trim() || 'Unknown';
      const firstName = fullname.split(' ')[0] || 'Member';
      const email =
        row.Email?.trim().toLowerCase() ||
        row.email?.trim().toLowerCase() ||
        `${generateRandomString()}@gmail.com`;
      const phone = row.Phone?.toString().trim() || row.phone?.toString().trim() || '';

      return {
        fullname,
        email,
        phone,
        password: firstName, // Unhashed password set to first name
        role: 'member',
        signupApproved: true,
        signupDisapproved: false,
        address: row.Address?.trim() || row.address?.trim() || '',
        dateOfBirth: today,

        // Spouse fields set to null
        spouseName: null,
        spouseEmail: null,
        spousePhone: null,

        // Beneficiary gets same info
        beneficiary: fullname,
        beneficiaryEmail: email,
        beneficiaryPhone: phone,

        // Next of Kin gets same info
        nextOfKin: fullname,
        nextOfKinEmail: email,
        nextOfKinPhone: phone,

        companyAtRetirement: 'MPN',
        departmentOfRetirement: 'Geology',
        locationOfRetirement: 'Lagos',
        dateOfRetirement: today,

        registration: {
          payment: true,
          amount: Number(row.registrationFeePaid) || 0,
          dueDate: null,
        },
        dues: new Map(),
      };
    });

    // 2. Remove internal duplicates within the uploaded file
    const seenExcelEmails = new Set();
    const fileUniqueMembers = members.filter((member) => {
      if (seenExcelEmails.has(member.email)) return false;
      seenExcelEmails.add(member.email);
      return true;
    });

    // 3. Filter out emails that ALREADY exist in the Database
    const existingUsers = await User.find({
      email: { $in: Array.from(seenExcelEmails) },
    }).select('email');

    const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));

    const newMembersToImport = fileUniqueMembers.filter(
      (m) => !existingEmails.has(m.email)
    );

    if (newMembersToImport.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'All members in the file already exist in the database.',
      });
    }

    // 4. Export unhashed credentials to an Excel file
    const exportData = newMembersToImport.map((m) => ({
      FullName: m.fullname,
      Email: m.email,
      Phone: m.phone,
      UnhashedPassword: m.password, // Plain text password (first name)
      Company: m.companyAtRetirement,
      Department: m.departmentOfRetirement,
      Beneficiary: m.beneficiary,
      NextOfKin: m.nextOfKin,
      DateOfBirth: m.dateOfBirth.toISOString().split('T')[0],
    }));

    const exportWorksheet = xlsx.utils.json_to_sheet(exportData);
    const exportWorkbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(exportWorkbook, exportWorksheet, 'Created Users');

    const exportPath = path.join(__dirname, '../created-members-credentials.xlsx');
    xlsx.writeFile(exportWorkbook, exportPath);

    // 5. Hash passwords before inserting into MongoDB
    const hashedMembers = await Promise.all(
      newMembersToImport.map(async (member) => {
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(member.password, salt);

        return {
          ...member,
          password: hashedPassword,
        };
      })
    );

    // 6. Bulk Insert into Database
    const created = await User.insertMany(hashedMembers, {
      ordered: false,
    });

    // 7. Response payload includes unhashed passwords for reference
    const userCredentialsResponse = newMembersToImport.map((m) => ({
      fullname: m.fullname,
      email: m.email,
      password: m.password,
    }));

    res.status(201).json({
      success: true,
      message: `Successfully imported ${created.length} new members. Existing members were skipped.`,
      exportedExcel: 'created-members-credentials.xlsx',
      importedUsers: userCredentialsResponse,
    });
  } catch (err) {
    console.error('Import error:', err);
    res.status(500).json({
      success: false,
      message: err.message || 'Import failed',
    });
  }
});


const debugImportEmranMembers = asyncHandler(async (req, res) => {
  try {
    // Path to Excel in root folder (same level as index.js)
    const excelPath = path.join(__dirname, '../emranDatabase.xlsx');
    console.log('Reading Excel from:', excelPath);

    if (!require('fs').existsSync(excelPath)) {
      throw new Error('Excel file not found! Check name and location.');
    }

    const workbook = xlsx.readFile(excelPath);
    const sheetName = 'Form Responses 1';
    if (!workbook.Sheets[sheetName]) {
      throw new Error(`Sheet "${sheetName}" not found!`);
    }

    const sheet = workbook.Sheets[sheetName];

    // Convert to array of arrays (raw, no header assumption)
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, raw: false, blankrows: false });

    console.log(`Found ${rows.length} rows (including header)`);

    // Log header
    console.log('HEADER ROW (index 0):', rows[0]);

    // Log first 5 data rows (index 1 to 5)
    console.log('FIRST 5 DATA ROWS:');
    rows.slice(1, 6).forEach((row, index) => {
      console.log(`Row ${index + 1}:`, row);
    });

    // Stop here — no import
    res.status(200).json({
      success: true,
      message: 'Debug complete - check server logs for raw Excel data',
      rowCount: rows.length,
      headerExample: rows[0],
      firstRowExample: rows[1] || 'No data rows',
    });
  } catch (err) {
    console.error('Debug error:', err);
    res.status(500).json({
      success: false,
      message: 'Debug failed',
      error: err.message,
    });
  }
});

// DELETE ALL USERS (Admin only - VERY DANGEROUS)
const deleteAllUsers = asyncHandler(async (req, res) => {
  try {
    // Count before delete
    const countBefore = await User.countDocuments();

    // Delete everything
    const result = await User.deleteMany({});

    res.status(200).json({
      success: true,
      message: `Successfully deleted ${result.deletedCount} users`,
      before: countBefore,
      after: await User.countDocuments(),
    });
  } catch (err) {
    console.error('Delete all users error:', err);
    res.status(500).json({
      success: false,
      message: 'Failed to delete users',
      error: err.message,
    });
  }
});
module.exports = { importEmranMembers, debugImportEmranMembers, deleteAllUsers };