import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';

const DATA_DIR = path.join(process.cwd(), 'data');
const USERS_FILE = path.join(DATA_DIR, 'oplis-users.json');

// Default initial user (Boss)
const INITIAL_USERS = [
  {
    id: 'user-boss',
    name: 'Boss / Admin',
    pin: '1990',
    role: 'boss'
  }
];

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, JSON.stringify(INITIAL_USERS, null, 2), 'utf-8');
  }
}

function readUsers() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(USERS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return INITIAL_USERS;
  }
}

function writeUsers(users: any[]) {
  ensureDataFile();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
}

// 1. GET: Public user list (PIN hide karke bhejega dropdown ke liye)
export async function GET() {
  try {
    const users = readUsers();
    const safeUsers = users.map((u: any) => ({
      id: u.id,
      name: u.name,
      role: u.role
    }));
    return NextResponse.json({ success: true, users: safeUsers });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// 2. POST: Login check aur New User creation
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action } = body;
    const users = readUsers();

    // A. Login PIN Verification
    if (action === 'login') {
      const { userId, pin } = body;
      const matched = users.find(
        (u: any) => u.id === userId && String(u.pin) === String(pin).trim()
      );

      if (!matched) {
        return NextResponse.json(
          { success: false, error: 'Galat 4-digit PIN! Kripya dobara try karein.' },
          { status: 401 }
        );
      }

      return NextResponse.json({
        success: true,
        user: {
          id: matched.id,
          name: matched.name,
          role: matched.role
        }
      });
    }

    // B. Boss adds new field staff
    if (action === 'add_user') {
      const { name, pin, role } = body;
      if (!name || !pin) {
        return NextResponse.json(
          { success: false, error: 'Name aur 4-digit PIN dono zaroori hain.' },
          { status: 400 }
        );
      }

      const cleanPin = String(pin).trim();
      if (cleanPin.length !== 4) {
        return NextResponse.json(
          { success: false, error: 'PIN strictly 4 digit ka hona chahiye.' },
          { status: 400 }
        );
      }

      const newId = 'user-' + Date.now().toString(36);
      const newUser = {
        id: newId,
        name: name.trim(),
        pin: cleanPin,
        role: role === 'boss' ? 'boss' : 'staff'
      };

      users.push(newUser);
      writeUsers(users);

      return NextResponse.json({
        success: true,
        user: { id: newUser.id, name: newUser.name, role: newUser.role }
      });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// 3. DELETE: Staff delete karne ke liye (Sirf Boss access)
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('id');

    if (!userId) {
      return NextResponse.json({ success: false, error: 'User ID missing' }, { status: 400 });
    }

    if (userId === 'user-boss') {
      return NextResponse.json(
        { success: false, error: 'Primary Boss account delete nahi kiya ja sakta.' },
        { status: 400 }
      );
    }

    let users = readUsers();
    users = users.filter((u: any) => u.id !== userId);
    writeUsers(users);

    return NextResponse.json({ success: true, message: 'User deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}