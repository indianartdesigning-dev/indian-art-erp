import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { workerModuleAccessError } from "@/lib/worker-access";

type Product = {
  id: number;
  name: string;
  category: string;
  unit: string;
  description: string;
  purchaseRate: number;
  salesRate: number;
  gst: number;
  hsn: string;
  active: boolean;
  stockTracked: boolean;
  reorderLevel: number;
};

function readProducts(): Product[] {
  return readRecords<Product>("products.json");
}

function writeProducts(products: Product[]) {
  writeRecords("products.json", products);
}

// ========================================
// GET - Load all products
// ========================================

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "products");
  if (accessError) return accessError;
  try {
    const products = readProducts();

    return NextResponse.json(products);
  } catch (error) {
    console.error("Products GET error:", error);

    return NextResponse.json(
      {
        error: "Products load nahi ho paaye.",
      },
      {
        status: 500,
      }
    );
  }
}

// ========================================
// POST - Add new product
// ========================================

export async function POST(request: Request) {
  const accessError = workerModuleAccessError(request, "products");
  if (accessError) return accessError;
  try {
    const data = await request.json();
    const unit = String(data.unit ?? "").trim();

    if (!data.name || !data.category || !unit) {
      return NextResponse.json(
        {
          error:
            "Product Name, Category aur Unit required hain.",
        },
        {
          status: 400,
        }
      );
    }

    const products = readProducts();

    const newProduct: Product = {
      id: Date.now(),

      name: String(data.name),

      category: String(data.category),

      unit,

      description: String(data.description ?? ""),

      purchaseRate: Number(data.purchaseRate || 0),

      salesRate: Number(data.salesRate || 0),

      gst: Number(data.gst || 0),

      hsn: String(data.hsn || ""),

      active: data.active !== false,
      stockTracked: data.stockTracked === true,
      reorderLevel: Math.max(0, Number(data.reorderLevel) || 0),
    };

    products.unshift(newProduct);

    writeProducts(products);

    return NextResponse.json(newProduct, {
      status: 201,
    });
  } catch (error) {
    console.error("Products POST error:", error);

    return NextResponse.json(
      {
        error: "Product save nahi ho paaya.",
      },
      {
        status: 500,
      }
    );
  }
}

// ========================================
// PUT - Update existing product
// ========================================

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "products");
  if (accessError) return accessError;
  try {
    const data = await request.json();
    const unit = String(data.unit ?? "").trim();

    const productId = Number(data.id);

    if (!productId) {
      return NextResponse.json(
        {
          error: "Product ID required hai.",
        },
        {
          status: 400,
        }
      );
    }

    if (!data.name || !data.category || !unit) {
      return NextResponse.json(
        {
          error:
            "Product Name, Category aur Unit required hain.",
        },
        {
          status: 400,
        }
      );
    }

    const products = readProducts();

    const productIndex = products.findIndex(
      (product) => product.id === productId
    );

    if (productIndex === -1) {
      return NextResponse.json(
        {
          error: "Product nahi mila.",
        },
        {
          status: 404,
        }
      );
    }

    if (products[productIndex].stockTracked && data.stockTracked !== true) {
      return NextResponse.json(
        { error: "Stock tracking cannot be disabled after it has been enabled." },
        { status: 409 }
      );
    }

    const updatedProduct: Product = {
      id: productId,

      name: String(data.name),

      category: String(data.category),

      unit,

      description: String(data.description ?? ""),

      purchaseRate: Number(data.purchaseRate || 0),

      salesRate: Number(data.salesRate || 0),

      gst: Number(data.gst || 0),

      hsn: String(data.hsn || ""),

      active: data.active !== false,
      stockTracked: data.stockTracked === true,
      reorderLevel: Math.max(0, Number(data.reorderLevel) || 0),
    };

    products[productIndex] = updatedProduct;

    writeProducts(products);

    return NextResponse.json(updatedProduct);
  } catch (error) {
    console.error("Products PUT error:", error);

    return NextResponse.json(
      {
        error: "Product update nahi ho paaya.",
      },
      {
        status: 500,
      }
    );
  }
}

// ========================================
// DELETE - Permanently remove product
// ========================================

export async function DELETE(request: Request) {
  const accessError = workerModuleAccessError(request, "products");
  if (accessError) return accessError;
  try {
    const data = await request.json();

    const productId = Number(data.id);

    if (!productId) {
      return NextResponse.json(
        {
          error: "Product ID required hai.",
        },
        {
          status: 400,
        }
      );
    }

    const products = readProducts();

    const productIndex = products.findIndex((product) => product.id === productId);
    if (productIndex < 0) {
      return NextResponse.json(
        {
          error: "Product nahi mila.",
        },
        {
          status: 404,
        }
      );
    }

    const remaining = products.filter((product) => product.id !== productId);
    writeProducts(remaining);

    return NextResponse.json({
      success: true,
      deleted: true,
      message: "Product deleted.",
    });
  } catch (error) {
    console.error("Products DELETE error:", error);

    return NextResponse.json(
      {
        error: "Product delete nahi ho paaya.",
      },
      {
        status: 500,
      }
    );
  }
}