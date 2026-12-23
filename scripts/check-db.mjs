/**
 * Checks MONGODB_URI before you waste time guessing. Validates the shape of the
 * string, connects, proves the user can write, and translates Atlas's famously
 * vague errors into the thing you actually need to change.
 *
 *   npm run check:db
 */
import 'dotenv/config';
import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI || '';
const problems = [];
const warnings = [];

function mask(value) {
  // Never print the password. Split on the LAST "@" so a password that
  // itself contains an unencoded @ cannot leak its tail into the output.
  const at = value.lastIndexOf("@");
  const sep = value.indexOf("//");
  if (at === -1 || sep === -1 || at < sep) return value;
  const user = value.slice(sep + 2, at).split(":")[0];
  return value.slice(0, sep + 2) + user + ":********" + value.slice(at);
}

console.log('\nChecking MONGODB_URI\n');

if (!uri) {
  console.error('  MONGODB_URI is not set. Add it to AMSBillingBE/.env\n');
  process.exit(1);
}

console.log(`  URI: ${mask(uri)}`);

// --- shape checks, before we even dial out ---

if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
  problems.push('It must start with mongodb:// or mongodb+srv://');
}

const afterScheme = uri.replace(/^mongodb(\+srv)?:\/\//, '');
const atCount = (afterScheme.match(/@/g) || []).length;

if (atCount === 0) {
  warnings.push('No username:password in the URI. Atlas clusters normally need one.');
} else if (atCount > 1) {
  problems.push(
    'More than one "@" found. If your password contains @ : / ? # or %, it must be ' +
      'percent-encoded (@ becomes %40, # becomes %23, / becomes %2F).'
  );
}

// Database name: everything between the host and the "?" query string.
const hostAndPath = afterScheme.split('@').pop() || '';
const pathPart = hostAndPath.split('?')[0];
const dbName = pathPart.includes('/') ? pathPart.split('/').slice(1).join('/') : '';

if (!dbName) {
  warnings.push(
    'No database name in the URI, so MongoDB will use "test". Add /ams_billing ' +
      'before the "?" - e.g. ...mongodb.net/ams_billing?retryWrites=true'
  );
} else {
  console.log(`  Database: ${dbName}`);
}

if (problems.length) {
  console.error('\n  Cannot continue:\n');
  for (const p of problems) console.error(`   - ${p}`);
  console.error('');
  process.exit(1);
}

// --- actually connect ---

console.log('\n  Connecting...');
const started = Date.now();

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000 });
} catch (err) {
  console.error(`\n  Could not connect.\n`);

  const message = String(err?.message || '');
  const codeName = err?.codeName || err?.code;

  if (/bad auth|Authentication failed|AtlasError/i.test(message) || codeName === 8000) {
    console.error('   Cause: MongoDB rejected the username or password.');
    console.error('   Fix:   In Atlas, open Database Access and confirm the user exists.');
    console.error('          Reset its password to something with only letters and numbers,');
    console.error('          then paste the new password into MONGODB_URI.');
  } else if (/querySrv ENOTFOUND|getaddrinfo ENOTFOUND/i.test(message)) {
    console.error('   Cause: That cluster hostname does not resolve.');
    console.error('   Fix:   Copy the connection string again from Atlas:');
    console.error('          Connect > Drivers > Node.js. Check for a typo in the host.');
  } else if (/IP that isn|whitelist|ReplicaSetNoPrimary|ETIMEDOUT|ECONNREFUSED/i.test(message)) {
    console.error('   Cause: The cluster is unreachable - almost always IP access.');
    console.error('   Fix:   In Atlas, open Network Access and add your current IP.');
    console.error('          If you are on a changing connection, add 0.0.0.0/0 while testing.');
  } else {
    console.error(`   ${message}`);
  }

  console.error('');
  process.exit(1);
}

console.log(`  Connected in ${Date.now() - started}ms`);
console.log(`  Server database: ${mongoose.connection.name}`);

// --- prove the credentials can actually write, not just read ---

try {
  const probe = mongoose.connection.collection('_startup_check');
  const doc = await probe.insertOne({ at: new Date() });
  await probe.deleteOne({ _id: doc.insertedId });
  console.log('  Write test: passed');
} catch (err) {
  console.error('\n  Connected, but this user cannot write.\n');
  console.error('   Fix: In Atlas > Database Access, edit the user and give it');
  console.error('        "Read and write to any database".');
  console.error(`\n   (${err.message})\n`);
  await mongoose.disconnect();
  process.exit(1);
}

const billCount = await mongoose.connection.collection('bills').countDocuments().catch(() => 0);
console.log(`  Bills already stored: ${billCount}`);

if (warnings.length) {
  console.log('\n  Worth fixing:\n');
  for (const w of warnings) console.log(`   - ${w}`);
}

console.log('\n  Database is ready.\n');
await mongoose.disconnect();
process.exit(0);
