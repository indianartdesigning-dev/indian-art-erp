import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import type { OfficerProfile } from '@/lib/types/oplis';

export const dynamic = 'force-dynamic';

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'oplis-officers.json');

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2), 'utf-8');
  }
}

function readOfficers(): OfficerProfile[] {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function writeOfficers(data: OfficerProfile[]) {
  ensureDataFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// 1. GET: Fetch with Role-Based & Staff Ownership Filtering
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const viewFilter = searchParams.get('viewFilter') || 'all';
    const userRole = searchParams.get('userRole') || 'staff';
    const currentUserId = searchParams.get('userId') || '';
    const filterStaffId = searchParams.get('filterStaffId'); // Boss view ke liye optional filter

    let list = readOfficers();

    // 🔒 Security Filter: Agar user Boss nahi hai, toh sirf uska apna data dikhao
    if (userRole !== 'boss') {
      list = list.filter((item: any) => {
        // Purane records jinme created_by nahi hai unko safe fallback handle karein
        return item.created_by_user_id === currentUserId || (!item.created_by_user_id && currentUserId === 'user-boss');
      });
    } else if (filterStaffId && filterStaffId !== 'ALL') {
      // Agar Boss kisi specific staff ka data filter karke dekhna chahe
      list = list.filter((item: any) => item.created_by_user_id === filterStaffId);
    }

    // View Filter (Strategic vs Bottlenecks)
    if (viewFilter === 'strategic') {
      list = list.filter(
        (o) =>
          Number(o.power_level) >= 4 &&
          (o.relationship_warmth === 'Strong Advocate' || o.relationship_warmth === 'Warm')
      );
    } else if (viewFilter === 'bottlenecks') {
      list = list.filter(
        (o) =>
          Number(o.power_level) >= 4 &&
          (o.relationship_warmth === 'Cold' || o.relationship_warmth === 'Blocked / Hostile')
      );
    }

    return NextResponse.json(list);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// 2. POST: Create New Officer Record with Creator Tagging
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const list = readOfficers();

    const newId = 'OFF-' + Date.now().toString(36).toUpperCase();
    const newOfficer: any = {
      ...body,
      officer_id: newId,
      // User tracking tags
      created_by_user_id: body.created_by_user_id || 'user-boss',
      created_by_name: body.created_by_name || 'Admin',
      created_at: new Date().toISOString()
    };

    list.unshift(newOfficer);
    writeOfficers(list);

    return NextResponse.json({ success: true, officer: newOfficer });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// 3. PUT: Update Officer Record
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const list = readOfficers();

    const idx = list.findIndex((o) => o.officer_id === body.officer_id);
    if (idx === -1) {
      return NextResponse.json({ error: 'Officer record nahi mila' }, { status: 404 });
    }

    // Preserve original creator metadata
    list[idx] = {
      ...list[idx],
      ...body,
      updated_at: new Date().toISOString()
    };

    writeOfficers(list);
    return NextResponse.json({ success: true, officer: list[idx] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// 4. DELETE: Remove Officer Record
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID parameter missing hai' }, { status: 400 });
    }

    let list = readOfficers();
    list = list.filter((o) => o.officer_id !== id);
    writeOfficers(list);

    return NextResponse.json({ success: true, message: 'Deleted' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}