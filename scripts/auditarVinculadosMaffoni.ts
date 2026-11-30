
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";

// ============================================================
// MODELOS DE AUDITORÍA
// ============================================================

/**
 * Información comercial de referencia para identificar
 * a los productores vinculados a Gerardo Maffoni.
 */
interface ProductorAuditoria {
    nombre: string;
    matricula: string;
    ejecutivaEsperada: string;
}

/**
 * Estructura de los registros provenientes de los
 * catálogos locales de productores de las aseguradoras.
 */
interface ProductorCatalogo {
    codigo: string | number;
    nombre: string;
    matricula?: string | number | null;
    estado_id?: number;
}

/**
 * Código comercial cuya titularidad debe verificarse
 * antes de realizar una modificación en Firestore.
 */
interface CodigoAuditoria {
    aseguradoraId: string;
    codigo: string;
    descripcion: string;
}

// ============================================================
// CONFIGURACIÓN
// ============================================================

/**
 * Productores pendientes de identificación definitiva,
 * cuyas matrículas fueron confirmadas comercialmente.
 */
const PRODUCTORES_PENDIENTES: ProductorAuditoria[] = [
    {
        nombre: "MARTA MUSACHI",
        matricula: "103463",
        ejecutivaEsperada: "claudia-andrade"
    },
    {
        nombre: "VIVIANA ROCCATAGLIATA",
        matricula: "104411",
        ejecutivaEsperada: "claudia-andrade"
    },
    {
        nombre: "LISANDRO GSCHWIND",
        matricula: "101540",
        ejecutivaEsperada: "jessica-tassone"
    },
    {
        nombre: "GABRIEL COLANDER",
        matricula: "110410",
        ejecutivaEsperada: "andrea-collia"
    }
];

/**
 * Productores identificados durante la auditoría anterior.
 *
 * Su vínculo con Maffoni es comercial y no implica
 * una relación de dependencia organizativa.
 */
const PRODUCTORES_EXISTENTES: ProductorAuditoria[] = [
    {
        nombre: "OFELIA BRITEZ",
        matricula: "84476",
        ejecutivaEsperada: "jessica-tassone"
    },
    {
        nombre: "ANALIA LOPEZ",
        matricula: "104164",
        ejecutivaEsperada: "andrea-collia"
    },
    {
        nombre: "CARLOS CORONEL",
        matricula: "103910",
        ejecutivaEsperada: "claudia-andrade"
    },
    {
        nombre: "FEDERICO PEREYRA",
        matricula: "104337",
        ejecutivaEsperada: "claudia-andrade"
    },
    {
        nombre: "NICOLAS KLOSKOWSKI",
        matricula: "96974",
        ejecutivaEsperada: "andrea-collia"
    },
    {
        nombre: "LUCIANA DELGADO",
        matricula: "106944",
        ejecutivaEsperada: "andrea-collia"
    }
];

const MAFFONI: ProductorAuditoria = {
    nombre: "GERARDO MAFFONI",
    matricula: "104193",
    ejecutivaEsperada: "claudia-andrade"
};

const TARTALO_ID = "excel-fila-284";

/**
 * Códigos propios e institucionales que requieren
 * una revisión de titularidad y situación comercial.
 */
const CODIGOS_AUDITAR: CodigoAuditoria[] = [
    {
        aseguradoraId: "mercantil-andina",
        codigo: "17236",
        descripcion: "Código propio de Gerardo Maffoni"
    },
    {
        aseguradoraId: "mercantil-andina",
        codigo: "99367",
        descripcion: "Código institucional anterior"
    },
    {
        aseguradoraId: "rio-uruguay",
        codigo: "17280",
        descripcion: "Código propio de Gerardo Maffoni"
    },
    {
        aseguradoraId: "rio-uruguay",
        codigo: "13610",
        descripcion: "Código institucional anterior"
    },
    {
        aseguradoraId: "mercantil-andina",
        codigo: "96942",
        descripcion: "Código confirmado de Lisandro Gschwind"
    }
];

const RUTA_CATALOGO_MERCANTIL = path.resolve(
    process.cwd(),
    "src/companias/mercantil/models/data/productoresMA.json"
);

const RUTA_CATALOGO_RUS = path.resolve(
    process.cwd(),
    "src/companias/rus/data/productoresRus-matricula.json"
);

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza nombres para facilitar la comparación
 * independientemente de tildes, puntuación y orden.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .trim()
        .split(/\s+/)
        .sort()
        .join(" ");
}

/**
 * Determina si todos los términos de un nombre de referencia
 * están presentes en el nombre registrado.
 *
 * Permite detectar nombres completos que incluyen
 * segundos nombres o apellidos adicionales.
 *
 * Una coincidencia por nombre constituye únicamente
 * un candidato para revisión, no una identidad confirmada.
 */
function coincideNombre(
    nombreRegistrado: string,
    nombreBuscado: string
): boolean {

    const palabrasRegistradas = new Set(
        normalizarNombre(nombreRegistrado).split(" ")
    );

    const palabrasBuscadas =
        normalizarNombre(nombreBuscado).split(" ");

    return palabrasBuscadas.every(
        palabra => palabrasRegistradas.has(palabra)
    );
}

/**
 * Carga un catálogo local de productores.
 *
 * Si el archivo no existe o su estructura no corresponde
 * a un arreglo, la auditoría se interrumpe para evitar
 * interpretar información incompleta como ausencia de datos.
 */
function cargarCatalogo(ruta: string): ProductorCatalogo[] {

    if (!fs.existsSync(ruta)) {

        throw new Error(
            `No se encontró el catálogo: ${ruta}`
        );
    }

    const contenido: unknown = JSON.parse(
        fs.readFileSync(ruta, "utf8")
    );

    if (!Array.isArray(contenido)) {

        throw new Error(
            `El catálogo no contiene un arreglo: ${ruta}`
        );
    }

    for (const registro of contenido) {

        if (
            !registro ||
            typeof registro.nombre !== "string" ||
            (
                typeof registro.codigo !== "string" &&
                typeof registro.codigo !== "number"
            )
        ) {
            throw new Error(
                `Registro inválido en el catálogo: ${ruta}`
            );
        }
    }

    return contenido as ProductorCatalogo[];
}

/**
 * Presenta exclusivamente información relevante
 * para la auditoría comercial y organizativa.
 *
 * Se excluyen datos de contacto y otros datos personales
 * que no son necesarios para resolver esta migración.
 */
function mostrarProductor(productor: PAS): void {

    console.dir({
        id: productor.id,
        nombre: productor.nombre,
        matricula: productor.matricula,
        estado: productor.estado,
        clasificacion: productor.clasificacion,
        vinculo: productor.vinculo,
        ejecutivaId: productor.ejecutivaId,
        tipoGestion: productor.tipoGestion,
        productorSuperiorId: productor.productorSuperiorId,
        companias: productor.companias,
        otrasCompanias: productor.otrasCompanias,
        particularidades: productor.particularidades
    }, {
        depth: null,
        colors: true
    });
}

// ============================================================
// AUDITORÍA DE PRODUCTORES
// ============================================================

/**
 * Busca productores en Firestore mediante matrícula
 * y coincidencias de nombre.
 *
 * Las coincidencias se consolidan por ID para evitar
 * contabilizar dos veces un mismo documento.
 */
function auditarProductorFirestore(
    referencia: ProductorAuditoria,
    productores: PAS[]
) {

    const porMatricula = productores.filter(
        productor =>
            productor.matricula === referencia.matricula
    );

    const porNombre = productores.filter(
        productor =>
            coincideNombre(
                productor.nombre,
                referencia.nombre
            )
    );

    const coincidencias = Array.from(
        new Map(
            [...porMatricula, ...porNombre].map(
                productor => [productor.id, productor]
            )
        ).values()
    );

    console.log("\nCOINCIDENCIAS EN FIRESTORE:");

    if (coincidencias.length === 0) {

        console.log("Sin coincidencias.");

    } else {

        for (const productor of coincidencias) {

            mostrarProductor(productor);

            console.table({
                coincideMatricula:
                    productor.matricula === referencia.matricula,

                coincideEjecutiva:
                    productor.ejecutivaId ===
                    referencia.ejecutivaEsperada,

                gestionDirecta:
                    productor.tipoGestion ===
                    "EJECUTIVA_ASIGNADA",

                sinProductorSuperior:
                    !productor.productorSuperiorId
            });
        }
    }

    return {
        nombre: referencia.nombre,
        matricula: referencia.matricula,
        porMatricula: porMatricula.length,
        porNombre: porNombre.length,
        documentosEncontrados: coincidencias.length
    };
}

/**
 * Busca candidatos en un catálogo comercial mediante
 * matrícula y nombre, incluyendo registros inactivos.
 *
 * La ausencia en un catálogo local no demuestra
 * que el productor carezca de un código comercial.
 */
function auditarProductorCatalogo(
    referencia: ProductorAuditoria,
    catalogo: ProductorCatalogo[],
    aseguradora: string
): void {

    const coincidencias = catalogo.filter(
        productor =>
            String(productor.matricula ?? "").trim() ===
                referencia.matricula ||
            coincideNombre(
                productor.nombre,
                referencia.nombre
            )
    );

    console.log(`\nCATÁLOGO ${aseguradora}:`);

    if (coincidencias.length === 0) {

        console.log("Sin coincidencias.");

        return;
    }

    console.table(
        coincidencias.map(productor => ({
            codigo: productor.codigo,
            nombre: productor.nombre,
            matricula: productor.matricula ?? null,
            estado_id: productor.estado_id ?? null,
            coincideMatricula:
                String(productor.matricula ?? "").trim() ===
                referencia.matricula
        }))
    );
}

// ============================================================
// AUDITORÍA DE CÓDIGOS COMERCIALES
// ============================================================

/**
 * Identifica todos los productores que poseen un código
 * comercial determinado dentro de Firestore.
 *
 * No se presupone que un código institucional sea propio
 * del productor que actualmente lo tiene registrado.
 */
function auditarCodigoFirestore(
    referencia: CodigoAuditoria,
    productores: PAS[]
): void {

    const coincidencias = productores.flatMap(
        productor =>
            productor.companias.filter(
                compania =>
                    compania.aseguradoraId ===
                        referencia.aseguradoraId &&
                    compania.codigos.some(
                        codigo =>
                            codigo.trim() === referencia.codigo
                    )
            ).map(compania => ({
                id: productor.id,
                nombre: productor.nombre,
                matricula: productor.matricula,
                estadoPAS: productor.estado,
                estadoCodigo: compania.estado,
                valorOriginal: compania.valorOriginal ?? null
            }))
    );

    console.log("\nTITULARIDAD EN FIRESTORE:");

    if (coincidencias.length === 0) {

        console.log("Código no registrado en Firestore.");

        return;
    }

    console.table(coincidencias);
}

/**
 * Busca un código comercial exacto en el catálogo
 * correspondiente a la aseguradora.
 */
function auditarCodigoCatalogo(
    referencia: CodigoAuditoria,
    catalogo: ProductorCatalogo[]
): void {

    const coincidencias = catalogo.filter(
        productor =>
            String(productor.codigo).trim() ===
            referencia.codigo
    );

    console.log("\nREGISTROS EN EL CATÁLOGO:");

    if (coincidencias.length === 0) {

        console.log("Código no encontrado en el catálogo.");

        return;
    }

    console.table(
        coincidencias.map(productor => ({
            codigo: productor.codigo,
            nombre: productor.nombre,
            matricula: productor.matricula ?? null,
            estado_id: productor.estado_id ?? null
        }))
    );
}

// ============================================================
// AUDITORÍA DE TARTALO
// ============================================================

/**
 * Inspecciona el documento de Tartalo y posibles
 * registros adicionales asociados al mismo apellido.
 *
 * Su condición de contacto comercial requiere un
 * tratamiento independiente de las altas de PAS.
 */
function auditarTartalo(productores: PAS[]): void {

    console.log("\n========================================");
    console.log("CASO ESPECIAL: TARTALO");
    console.log("========================================");

    const coincidencias = productores.filter(
        productor =>
            productor.id === TARTALO_ID ||
            coincideNombre(productor.nombre, "TARTALO")
    );

    if (coincidencias.length === 0) {

        console.log("No se encontraron documentos.");

        return;
    }

    for (const productor of coincidencias) {

        mostrarProductor(productor);
    }

    console.table({
        documentosEncontrados: coincidencias.length,
        documentoEsperado: TARTALO_ID,
        ejecutivaEsperada: "claudia-andrade"
    });
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la auditoría integral de los productores
 * vinculados comercialmente a Gerardo Maffoni.
 *
 * El procedimiento es exclusivamente de lectura:
 * no modifica Firestore ni los catálogos locales.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA VINCULADOS MAFFONI");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const productores = await repository.obtenerTodos();

    const catalogoMercantil = cargarCatalogo(
        RUTA_CATALOGO_MERCANTIL
    );

    const catalogoRUS = cargarCatalogo(
        RUTA_CATALOGO_RUS
    );

    console.table({
        productoresFirestore: productores.length,
        productoresCatalogoMercantil: catalogoMercantil.length,
        productoresCatalogoRUS: catalogoRUS.length
    });

    const referencias = [
        ...PRODUCTORES_PENDIENTES,
        ...PRODUCTORES_EXISTENTES,
        MAFFONI
    ];

    const resultados = referencias.map(referencia => {

        console.log("\n========================================");
        console.log(referencia.nombre);
        console.log(`Matrícula: ${referencia.matricula}`);
        console.log(
            `Ejecutiva esperada: ${referencia.ejecutivaEsperada}`
        );
        console.log("========================================");

        const resultado = auditarProductorFirestore(
            referencia,
            productores
        );

        auditarProductorCatalogo(
            referencia,
            catalogoMercantil,
            "MERCANTIL ANDINA"
        );

        auditarProductorCatalogo(
            referencia,
            catalogoRUS,
            "RÍO URUGUAY"
        );

        return resultado;
    });

    console.log("\n========================================");
    console.log("AUDITORÍA DE CÓDIGOS COMERCIALES");
    console.log("========================================");

    for (const referencia of CODIGOS_AUDITAR) {

        console.log("\n----------------------------------------");
        console.log(
            `${referencia.aseguradoraId} - ${referencia.codigo}`
        );
        console.log(referencia.descripcion);
        console.log("----------------------------------------");

        auditarCodigoFirestore(
            referencia,
            productores
        );

        const catalogo =
            referencia.aseguradoraId === "mercantil-andina"
                ? catalogoMercantil
                : catalogoRUS;

        auditarCodigoCatalogo(
            referencia,
            catalogo
        );
    }

    auditarTartalo(productores);

    console.log("\n========================================");
    console.log("RESUMEN DE COINCIDENCIAS");
    console.log("========================================");

    console.table(resultados);

    console.table({
        productoresFirestore: productores.length,
        productoresAuditados: referencias.length,

        encontrados: resultados.filter(
            resultado =>
                resultado.documentosEncontrados === 1
        ).length,

        sinCoincidencias: resultados.filter(
            resultado =>
                resultado.documentosEncontrados === 0
        ).length,

        coincidenciasMultiples: resultados.filter(
            resultado =>
                resultado.documentosEncontrados > 1
        ).length,

        codigosAuditados: CODIGOS_AUDITAR.length
    });

    console.log(
        "\nNo se realizaron escrituras en Firestore."
    );
}

main().catch(error => {

    console.error("\nError durante la auditoría:", error);

    process.exitCode = 1;
});
