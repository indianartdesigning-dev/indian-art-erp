import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { uniqueShipToBranches, type ShipToDetails } from "@/lib/ship-to";
import { workerModuleAccessError } from "@/lib/worker-access";

type Client = {
  id: number;
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  alternateMobile: string;
  email: string;
  billingAddress: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  pan: string;
  clientType: string;
  openingBalance: number;
  creditLimit: number;
  paymentTerms: string;
  notes: string;
  active: boolean;
  savedBranches?: ShipToDetails[];
};

type ClientInput = Partial<Client> & {
  company?: unknown;
  contact?: unknown;
  type?: unknown;
};

const dataDir = path.join(process.cwd(), "data");
const dataFile = path.join(dataDir, "clients.json");

const defaultClients: ClientInput[] = [
  {
    id: 1,
    company: "Canara Bank",
    contact: "Branch Manager",
    mobile: "9876543210",
    email: "branch@example.com",
    gstin: "23ABCDE1234F1Z5",
    city: "Bhubaneswar",
    type: "Bank",
  },
  {
    id: 2,
    company: "Central Bank of India",
    contact: "Regional Manager",
    mobile: "9876543211",
    email: "central@example.com",
    gstin: "23ABCDE5678F1Z5",
    city: "Bhopal",
    type: "Bank",
  },
  {
    id: 3,
    company: "Bank of India",
    contact: "Branch Manager",
    mobile: "9876543212",
    email: "boi@example.com",
    gstin: "23ABCDE9876F1Z5",
    city: "Indore",
    type: "Bank",
  },
];

function ensureDataFile() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(
      dataFile,
      JSON.stringify(defaultClients, null, 2),
      "utf-8"
    );
  }
}

function readClients(): Client[] {
  ensureDataFile();

  const fileData = fs.readFileSync(dataFile, "utf-8");

  if (!fileData.trim()) {
    return [];
  }

  const clients: unknown = JSON.parse(fileData);
  if (!Array.isArray(clients)) {
    throw new Error("Client data must be an array.");
  }
  return clients.map((client) => normalizeClient(client as ClientInput));
}

function normalizeClient(value: ClientInput): Client {
  const name = String(value.name ?? value.company ?? "");
  return {
    id: Number(value.id),
    name,
    companyName: String(value.companyName ?? value.company ?? name),
    contactPerson: String(value.contactPerson ?? value.contact ?? ""),
    mobile: String(value.mobile ?? ""),
    alternateMobile: String(value.alternateMobile ?? ""),
    email: String(value.email ?? ""),
    billingAddress: String(value.billingAddress ?? ""),
    city: String(value.city ?? ""),
    state: String(value.state ?? ""),
    pincode: String(value.pincode ?? ""),
    gstin: String(value.gstin ?? ""),
    pan: String(value.pan ?? ""),
    clientType: String(value.clientType ?? value.type ?? "Corporate"),
    openingBalance: Number(value.openingBalance ?? 0),
    creditLimit: Number(value.creditLimit ?? 0),
    paymentTerms: String(value.paymentTerms ?? "Immediate"),
    notes: String(value.notes ?? ""),
    active: value.active !== false,
    savedBranches: uniqueShipToBranches(Array.isArray(value.savedBranches) ? value.savedBranches : []),
  };
}

function writeClients(clients: Client[]) {
  ensureDataFile();

  fs.writeFileSync(
    dataFile,
    JSON.stringify(clients, null, 2),
    "utf-8"
  );
}

// GET - Load all clients
export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "clients");
  if (accessError) return accessError;
  try {
    const clients = readClients();

    return NextResponse.json(clients);
  } catch (error) {
    console.error("Clients GET error:", error);

    return NextResponse.json(
      { error: "Clients load nahi ho paaye." },
      { status: 500 }
    );
  }
}

// POST - Add new client
export async function POST(request: Request) {
  const accessError = workerModuleAccessError(request, "clients");
  if (accessError) return accessError;
  try {
    const data = await request.json();

    if (!String(data.name ?? data.company ?? "").trim()) {
      return NextResponse.json(
        {
          error: "Client / Company Name is required.",
        },
        { status: 400 }
      );
    }

    const clients = readClients();
    const storedClients: unknown = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
    if (!Array.isArray(storedClients)) {
      throw new Error("Client data must be an array.");
    }

    const id = clients.reduce((highest, client) => Math.max(highest, client.id), 0) + 1;
    const newClient = normalizeClient({ ...data, id });

    fs.writeFileSync(
      dataFile,
      JSON.stringify([...storedClients, newClient], null, 2),
      "utf-8"
    );

    return NextResponse.json(newClient, { status: 201 });
  } catch (error) {
    console.error("Clients POST error:", error);

    return NextResponse.json(
      { error: "Client save nahi ho paaya." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "clients");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as ClientInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid client ID is required." }, { status: 400 });
    }
    if (!String(data.name ?? data.company ?? "").trim()) {
      return NextResponse.json(
        { error: "Client / Company Name is required." },
        { status: 400 }
      );
    }

    const clients = readClients();
    const index = clients.findIndex((client) => client.id === id);
    if (index === -1) {
      return NextResponse.json({ error: "Client was not found." }, { status: 404 });
    }

    const existingClient = clients[index];
    const updatedClient = normalizeClient({
      ...existingClient,
      ...data,
      id,
      savedBranches: data.savedBranches ?? existingClient.savedBranches,
    });
    clients[index] = updatedClient;
    writeClients(clients);
    return NextResponse.json(updatedClient);
  } catch (error) {
    console.error("Clients PUT error:", error);
    return NextResponse.json({ error: "Client could not be updated." }, { status: 500 });
  }
}

// DELETE - Permanently delete client
export async function DELETE(request: Request) {
  const accessError = workerModuleAccessError(request, "clients");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as { id?: unknown };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid client ID is required." }, { status: 400 });
    }

    const clients = readClients();

    const updatedClients = clients.filter(
      (client) => client.id !== id
    );

    if (updatedClients.length === clients.length) {
      return NextResponse.json(
        { error: "Client was not found." },
        { status: 404 }
      );
    }

    writeClients(updatedClients);

    return NextResponse.json({
      success: true,
      message: "Client deleted.",
    });
  } catch (error) {
    console.error("Clients DELETE error:", error);

    return NextResponse.json(
      { error: "Client delete nahi ho paaya." },
      { status: 500 }
    );
  }
}