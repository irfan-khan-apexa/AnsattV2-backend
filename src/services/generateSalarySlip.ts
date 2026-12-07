import PDFDocument from "pdfkit";
import { Document, Packer, Paragraph, TextRun } from "docx";

import fs from "fs";
import path from "path";
import os from "os";

import { encrypt } from "../utils/encryption";
import templates from "../../templates";
import { uploadToCentralStorage } from "./uploadfileService";

// ================= TEMPLATE SELECTOR =================
function selectTemplateByName(name?: string) {
  if (!name) return null;

  const key = name.trim().toLowerCase();

  const exact = Object.entries(templates).find(
    ([tplName]) => tplName.toLowerCase() === key,
  );

  if (exact) return exact[1];

  const aliasMap: Record<string, string> = {
    standard: "standardSalaryTemplate",
    executive: "executiveSalaryTemplate",
  };

  if (aliasMap[key] && templates[aliasMap[key]]) {
    return templates[aliasMap[key]];
  }

  return null;
}

// ================= MAIN FUNCTION =================
export const createSalarySlip = async (
  salary: any,
  employee: any,
  templateName: string,
): Promise<{ pdf?: string; docx?: string }> => {
  console.log("createSalarySlip START");

  const filename = `SalarySlip-${employee.name}-${salary.month}-${Date.now()}`;

  // Create a unique temporary directory inside OS /tmp
  const tmpDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "salary-slip-"),
  );

  const pdfPath = path.join(tmpDir, `${filename}.pdf`);
  const docxPath = path.join(tmpDir, `${filename}.docx`);

  console.log("TEMP DIRECTORY:", tmpDir);

  const urls: { pdf?: string; docx?: string } = {};

  try {
    // ================= TEMPLATE =================
    const templateFn =
      selectTemplateByName(templateName) || templates["standardSalaryTemplate"];

    const content = templateFn({ employee, salary });

    // ================= PDF GENERATION =================
    console.log("Generating PDF...");

    const pdfDoc = new PDFDocument({
      autoFirstPage: true,
    });

    const pdfStream = fs.createWriteStream(pdfPath);

    pdfDoc.pipe(pdfStream);

    pdfDoc.fontSize(12).text(content, {
      align: "left",
    });

    const pdfFinished = new Promise<void>((resolve, reject) => {
      pdfStream.on("finish", resolve);
      pdfStream.on("error", reject);
      pdfDoc.on("error", reject);
    });

    pdfDoc.end();

    await pdfFinished;

    console.log("PDF generated successfully");

    // ================= DOCX GENERATION =================
    console.log("Generating DOCX...");

    const doc = new Document({
      sections: [
        {
          children: content.split("\n").map(
            (line) =>
              new Paragraph({
                children: [
                  new TextRun({
                    text: line.trim(),
                    size: 24,
                  }),
                ],
              }),
          ),
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);

    await fs.promises.writeFile(docxPath, buffer);

    console.log("DOCX generated successfully");

    // ================= PDF UPLOAD =================
    console.log("Uploading PDF to File Service...");

    const pdfBuffer = await fs.promises.readFile(pdfPath);

    const uploadedPdf = await uploadToCentralStorage({
      buffer: pdfBuffer,
      originalname: `${filename}.pdf`,
      mimetype: "application/pdf",
    } as any);

    urls.pdf = encrypt(uploadedPdf.fileId);

    console.log("PDF uploaded successfully");

    // ================= DOCX UPLOAD =================
    console.log("Uploading DOCX to File Service...");

    const docxBuffer = await fs.promises.readFile(docxPath);

    const uploadedDocx = await uploadToCentralStorage({
      buffer: docxBuffer,
      originalname: `${filename}.docx`,
      mimetype:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    } as any);

    urls.docx = encrypt(uploadedDocx.fileId);

    console.log("DOCX uploaded successfully");

    return urls;
  } catch (error: any) {
    console.error("Salary slip generation/upload failed:", error);

    throw new Error(`Salary slip generation/upload failed: ${error.message}`);
  } finally {
    // Always remove temporary files, even if upload fails
    try {
      await fs.promises.rm(tmpDir, {
        recursive: true,
        force: true,
      });

      console.log("Temporary salary files deleted");
    } catch (cleanupError) {
      console.error("Temporary file cleanup failed:", cleanupError);
    }
  }
};

export default createSalarySlip;
